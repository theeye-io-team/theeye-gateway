const Sockets = require('./sockets')
const Push = require('./push')
const Email = require('./email')
const Messages = require('./messages')
const logger = require('../../logger')('services:notifications')

// send at most one support alert of each kind during this period
const SUPPORT_ALERT_INTERVAL = 60 * 60 * 1000

class Notifications {
  constructor (app) {
    this.app = app
    let config = app.config.services.notifications

    this.sockets = new Sockets(app, config.sockets)
    this.push = new Push(app, config.push)
    this.email = new Email(app, config.email)
    this.messages = new Messages(app, config.messages)
    this.supportAlerts = new Map()
  }

  /**
   *
   * Never rejects. Callers do not wait for the result, and an unhandled
   * rejection terminates the process.
   *
   * @param {Error|Object} payload
   * @property {String} payload.subject
   * @property {String} payload.body
   * @property {String} payload.key identifies repeated alerts. default subject
   * @return {Promise}
   *
   */
  async eventNotifySupport (payload) {
    try {
      if (
        !this.app.config.app.supportEmail ||
        !this.app.config.services.notifications.email
      ) {
        return
      }

      let subject, body

      if (payload instanceof Error) {
        subject = payload.message
        body = payload.stack
      } else {
        subject = payload.subject
        body = payload.body
      }

      const key = (payload.key || subject)
      const now = Date.now()
      const last = this.supportAlerts.get(key)
      if (last && (now - last.sent) < SUPPORT_ALERT_INTERVAL) {
        last.skipped += 1
        return
      }
      this.supportAlerts.set(key, { sent: now, skipped: 0 })

      if (last?.skipped > 0) {
        body += `<p>${last.skipped} similar alerts were not sent since ${new Date(last.sent).toISOString()}</p>`
      }

      // email event
      await this.email.send({
        subject,
        body,
        address: this.app.config.app.supportEmail
      })
    } catch (err) {
      logger.error(`support alert not sent. ${err.message}`)
    }
  }
}

module.exports = Notifications

const { test } = require('node:test')
const assert = require('node:assert')
const Notifications = require('../server/services/notifications')
const Authentication = require('../server/services/authentication')

const config = {
  app: { supportEmail: 'support@example.com' },
  services: {
    notifications: { email: {} },
    authentication: { secret: 'test', expires: 60, strategies: {} }
  }
}

const createNotifications = (send) => {
  const service = Object.create(Notifications.prototype)
  service.app = { config }
  service.supportAlerts = new Map()
  service.email = { send }
  return service
}

test('repeated alerts are sent once per hour with the skipped count', async () => {
  const mails = []
  const service = createNotifications(async (mail) => mails.push(mail))
  const alert = { key: 'user-disabled:1', subject: 'DENIED', body: 'body' }

  const realNow = Date.now
  let now = realNow()
  Date.now = () => now
  try {
    for (let i = 0; i < 100; i++) { await service.eventNotifySupport(alert) }
    assert.strictEqual(mails.length, 1)

    await service.eventNotifySupport({ ...alert, key: 'user-disabled:2' })
    assert.strictEqual(mails.length, 2)

    now += 60 * 60 * 1000
    await service.eventNotifySupport(alert)
    assert.strictEqual(mails.length, 3)
    assert.match(mails[2].body, /99 similar alerts/)
  } finally {
    Date.now = realNow
  }
})

test('a rejected email does not terminate the process', async () => {
  const service = createNotifications(async () => {
    throw new Error('Daily message quota exceeded')
  })

  const unhandled = []
  const listener = (err) => unhandled.push(err)
  const listeners = process.listeners('unhandledRejection')
  process.removeAllListeners('unhandledRejection')
  process.on('unhandledRejection', listener)
  try {
    // not awaited, same as the callers
    service.eventNotifySupport({ subject: 'DENIED', body: 'body' })
    await new Promise(resolve => setTimeout(resolve, 20))
  } finally {
    process.removeListener('unhandledRejection', listener)
    listeners.forEach(fn => process.on('unhandledRejection', fn))
  }
  assert.deepStrictEqual(unhandled, [])
})

const createSession = async (enabled) => {
  const saved = []
  const alerts = []
  const app = {
    config,
    models: {
      session: class { async save () { saved.push(this); return this } }
    },
    service: {
      notifications: { eventNotifySupport: (alert) => alerts.push(alert) }
    }
  }
  const auth = app.service.authentication = Authentication(app)

  // only the selected fields are populated
  const stored = {
    user: { _id: 'u1', username: 'bot', email: 'bot@example.com', enabled },
    customer: { name: 'org' }
  }
  const member = {
    populate (path, fields) {
      this[path] = { _id: stored[path]._id }
      for (const name in fields) { this[path][name] = stored[path][name] }
      return this
    },
    async execPopulate () { return this }
  }

  let error
  await auth
    .createSession({ member, passport: { provider: 'theeye', protocol: 'local' } })
    .catch(err => { error = err })
  return { saved, alerts, error }
}

test('a disabled user does not get a session', async () => {
  const { saved, alerts, error } = await createSession(false)
  assert.strictEqual(error.status, 403)
  assert.strictEqual(saved.length, 0)
  assert.strictEqual(alerts[0].key, 'user-disabled:u1')
})

test('enabled users, and users without the field, get a session', async () => {
  for (const enabled of [true, undefined]) {
    const { saved, alerts, error } = await createSession(enabled)
    assert.strictEqual(error, undefined)
    assert.strictEqual(saved.length, 1)
    assert.strictEqual(alerts.length, 0)
  }
})

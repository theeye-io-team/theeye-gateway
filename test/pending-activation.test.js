const { test } = require('node:test')
const assert = require('node:assert')
const Authentication = require('../server/services/authentication')

const isPendingActivation = (user, passport) => {
  const app = {
    config: { services: { authentication: { secret: 'test' } } },
    models: { passport: { findOne: async () => passport } }
  }
  return Authentication(app).isPendingActivation(user)
}

test('an invited user without a local password is pending', async () => {
  assert.strictEqual(await isPendingActivation({ enabled: false, invitation_token: 'x' }, null), true)
})

test('disabled and active users are not pending', async () => {
  const passport = { protocol: 'local' }
  assert.strictEqual(await isPendingActivation({ enabled: false, invitation_token: '' }, passport), false)
  assert.strictEqual(await isPendingActivation({ enabled: false, invitation_token: 'x' }, passport), false)
  assert.strictEqual(await isPendingActivation({ enabled: false, invitation_token: null }, null), false)
  assert.strictEqual(await isPendingActivation({ enabled: true, invitation_token: 'x' }, null), false)
})

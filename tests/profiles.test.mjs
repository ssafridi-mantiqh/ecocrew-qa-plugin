import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig, validateConfig, passwordVarFor, personaNames, chooseProfile } from '../src/config.mjs'
import { doctor } from '../src/doctor.mjs'

const config = () => { const c = loadConfig(undefined, { ECOCREW_ADMIN_URL: 'https://x.sandbox.in', ECOCREW_SUPERADMIN_EMAIL: 'a@x.in' }); c.personas.subAdmin = null; return c }

test('web profile needs only the Super Admin password; full also needs mobile secrets', () => {
  const env = { ECOCREW_SUPERADMIN_PASSWORD: 'x' }
  assert.deepEqual(validateConfig(config(), env, { profile: 'web' }), [])
  const full = validateConfig(config(), env, { profile: 'full' })
  assert.ok(full.some((e) => /ECOCREW_CUSTOMER_OTP/.test(e)))
  assert.ok(validateConfig(config(), {}, { profile: 'web' }).some((e) => /ECOCREW_SUPERADMIN_PASSWORD/.test(e)))
})

test('web profile requires passwords only for the personas the tester configured, including custom ones', () => {
  const c = config()
  c.personas.accountsAdmin = { email: 'a@x.in' }
  assert.deepEqual(personaNames(c), ['superAdmin', 'accountsAdmin'])
  assert.equal(passwordVarFor('accountsAdmin'), 'ECOCREW_ACCOUNTS_ADMIN_PASSWORD')
  assert.equal(passwordVarFor('subAdmin'), 'ECOCREW_SUBADMIN_PASSWORD')
  const errs = validateConfig(c, { ECOCREW_SUPERADMIN_PASSWORD: 'x' }, { profile: 'web' })
  assert.deepEqual(errs, ['ECOCREW_ACCOUNTS_ADMIN_PASSWORD is not set'])
})

test('chooseProfile: explicit flag wins; phone chains or run b2c mean full; otherwise web', () => {
  assert.equal(chooseProfile({ argv: ['--profile', 'web'], needsPhone: true }), 'web')
  assert.equal(chooseProfile({ argv: [], needsPhone: true }), 'full')
  assert.equal(chooseProfile({ argv: ['run', 'b2c'], needsPhone: false }), 'full')
  assert.equal(chooseProfile({ argv: ['chains', 'run-all'], needsPhone: false }), 'web')
  assert.throws(() => chooseProfile({ argv: ['--profile', 'x'] }), /web or full/)
})

test('doctor in web profile skips adb, phone, apps, maestro and notifications and checks the admin URL', async () => {
  const exec = async () => { throw new Error('no external command should run in the web profile') }
  const fetched = []
  const fetchFn = async (u) => { fetched.push(u); return { ok: true, status: 200 } }
  const checks = await doctor({ exec, config: config(), env: { ECOCREW_SUPERADMIN_PASSWORD: 'x' }, profile: 'web', fetchFn })
  assert.deepEqual(checks.map((c) => c.id), ['node', 'target', 'admin-url', 'secrets'])
  assert.ok(checks.every((c) => c.ok), JSON.stringify(checks))
  assert.equal(fetched.length, 1)
})

test('doctor web profile reports an unreachable admin URL with a fix', async () => {
  const fetchFn = async () => { throw new Error('ENOTFOUND') }
  const checks = await doctor({ exec: async () => ({ code: 1, stdout: '' }), config: config(), env: { ECOCREW_SUPERADMIN_PASSWORD: 'x' }, profile: 'web', fetchFn })
  const c = checks.find((x) => x.id === 'admin-url')
  assert.equal(c.ok, false)
  assert.match(c.fix, /--url|adminUrl/)
})

test('validateConfig can be limited to the personas a run needs: an unused configured login does not block it', () => {
  const c = config()
  c.personas.subAdmin = { email: 's@x.in', role: 'r' }
  const env = { ECOCREW_SUPERADMIN_PASSWORD: 'x' }
  assert.deepEqual(validateConfig(c, env, { profile: 'web', personas: ['superAdmin'] }), [])
  assert.deepEqual(validateConfig(c, env, { profile: 'web' }), ['ECOCREW_SUBADMIN_PASSWORD is not set'])
})

test('a saved session stands in for the password until it expires', () => {
  const c = config()
  assert.deepEqual(validateConfig(c, {}, { profile: 'web', personas: ['superAdmin'], hasSession: () => true }), [])
  assert.deepEqual(validateConfig(c, {}, { profile: 'web', personas: ['superAdmin'], hasSession: () => false }), ['ECOCREW_SUPERADMIN_PASSWORD is not set'])
})

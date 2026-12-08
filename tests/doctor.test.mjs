import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.mjs'
import { listDevices, missingApps, APP_PACKAGES } from '../src/adb.mjs'
import { doctor } from '../src/doctor.mjs'

const ENV = {
  ECOCREW_SUPERADMIN_PASSWORD: 'a',
  ECOCREW_CUSTOMER_OTP: 'b',
  ECOCREW_EXECUTIVE_PASSWORD: 'c',
  ECOCREW_MANAGER_PASSWORD: 'd',
  MAESTRO_BIN: '/opt/maestro/bin/maestro'
}

/** Fake command runner keyed by "cmd arg arg". Unknown commands fail with code 127. */
const fakeExec = (answers) => async (cmd, args) => {
  const key = [cmd, ...args].join(' ')
  if (key in answers) return { stdout: answers[key], code: 0 }
  return { stdout: '', code: 127 }
}

const HEALTHY = {
  'adb version': 'Android Debug Bridge version 1.0.41',
  'adb devices': 'List of devices attached\nSERIAL1\tdevice\n\n',
  'adb -s SERIAL1 shell pm list packages': APP_PACKAGES.map((p) => `package:${p}`).join('\n'),
  '/opt/maestro/bin/maestro --version': '2.13.0\n',
  'adb -s SERIAL1 shell settings get global zen_mode': '1\n'
}

const config = () => {
  const c = loadConfig(undefined, { ECOCREW_ADMIN_URL: 'https://x.sandbox.in', ECOCREW_SUPERADMIN_EMAIL: 'a@x.in' })
  c.personas.subAdmin = null
  return c
}
const byId = (checks, id) => checks.find((c) => c.id === id)

test("doctor flags no device", async () => {
  const exec = fakeExec({ ...HEALTHY, 'adb devices': 'List of devices attached\n\n' })
  const device = byId(await doctor({ exec, config: config(), env: ENV }), 'device')
  assert.equal(device.ok, false)
  assert.equal(device.message, 'No phone connected over USB')
  assert.match(device.fix, /USB debugging/)
})

test("doctor flags a device in state 'unauthorized'", async () => {
  const exec = fakeExec({ ...HEALTHY, 'adb devices': 'List of devices attached\nSERIAL1\tunauthorized\n' })
  const device = byId(await doctor({ exec, config: config(), env: ENV }), 'device')
  assert.equal(device.ok, false)
  assert.equal(device.fix, 'Accept the USB debugging prompt on the phone')
})

test('listDevices parses serial and state', async () => {
  const exec = fakeExec({ 'adb devices': 'List of devices attached\nA1\tdevice\nB2\toffline\n\n' })
  assert.deepEqual(await listDevices(exec), [
    { serial: 'A1', state: 'device' },
    { serial: 'B2', state: 'offline' }
  ])
})

test("missingApps lists packages absent from 'pm list packages'", async () => {
  const exec = fakeExec({ 'adb -s SERIAL1 shell pm list packages': 'package:com.ecocrew.app.sit\npackage:com.android.chrome' })
  assert.deepEqual(await missingApps(exec, 'SERIAL1'), ['com.ecocrew.pickup.sit', 'com.ecocrew.warehouse.sit'])
})

test('doctor maestro check fails when version is not 2.13.0', async () => {
  const exec = fakeExec({ ...HEALTHY, '/opt/maestro/bin/maestro --version': '1.40.0\n' })
  const m = byId(await doctor({ exec, config: config(), env: ENV }), 'maestro')
  assert.equal(m.ok, false)
  assert.match(m.message, /2\.13\.0/)
})

test('doctor reports each missing secret in the secrets check', async () => {
  const exec = fakeExec(HEALTHY)
  const { ECOCREW_MANAGER_PASSWORD, ...env } = ENV
  const s = byId(await doctor({ exec, config: config(), env }), 'secrets')
  assert.equal(s.ok, false)
  assert.match(s.message, /ECOCREW_MANAGER_PASSWORD is not set/)
})

test('doctor flags Do Not Disturb off', async () => {
  const exec = fakeExec({ ...HEALTHY, 'adb -s SERIAL1 shell settings get global zen_mode': '0\n' })
  const n = byId(await doctor({ exec, config: config(), env: ENV }), 'notifications')
  assert.equal(n.ok, false)
  assert.match(n.fix, /Do Not Disturb/)
})

test('doctor passes with a fully healthy fake, checks in the documented order', async () => {
  const checks = await doctor({ exec: fakeExec(HEALTHY), config: config(), env: ENV })
  assert.deepEqual(checks.map((c) => c.id), ['node', 'target', 'adb', 'device', 'apps', 'maestro', 'secrets', 'notifications'])
  for (const c of checks) assert.equal(c.ok, true, `${c.id}: ${c.message}`)
})

test('web profile: a saved session counts as the login when no password is set', async () => {
  const fetchFn = async () => ({ ok: true, status: 200 })
  const run = (hasSession) => doctor({ exec: fakeExec({}), config: config(), env: {}, profile: 'web', fetchFn, hasSession })
  assert.equal(byId(await run(() => false), 'secrets').ok, false)
  assert.equal(byId(await run(() => true), 'secrets').ok, true)
})

test('doctor fails the target check, and fetches nothing, when no admin URL or Super Admin email is set', async () => {
  const fetched = []
  const fetchFn = async (u) => { fetched.push(u); return { ok: true, status: 200 } }
  const noUrl = config(); noUrl.env.adminUrl = ''
  const checks = await doctor({ exec: fakeExec({}), config: noUrl, env: ENV, profile: 'web', fetchFn })
  assert.equal(byId(checks, 'target').ok, false)
  assert.match(byId(checks, 'target').fix, /ECOCREW_ADMIN_URL/)
  assert.equal(byId(checks, 'admin-url').ok, false)
  assert.deepEqual(fetched, [])
  const noEmail = config(); noEmail.personas.superAdmin.email = ''
  const t = byId(await doctor({ exec: fakeExec({}), config: noEmail, env: ENV, profile: 'web', fetchFn }), 'target')
  assert.equal(t.ok, false)
  assert.match(t.fix, /ECOCREW_SUPERADMIN_EMAIL/)
})

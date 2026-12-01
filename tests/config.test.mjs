import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig, validateConfig } from '../src/config.mjs'

const FULL_ENV = {
  ECOCREW_SUPERADMIN_PASSWORD: 'sa-pass-xyz',
  ECOCREW_SUBADMIN_PASSWORD: 'sub-pass-xyz',
  ECOCREW_CUSTOMER_OTP: '4321',
  ECOCREW_EXECUTIVE_PASSWORD: 'exec-pass-xyz',
  ECOCREW_MANAGER_PASSWORD: 'mgr-pass-xyz'
}

test("loadConfig defaults slot to Evening, executivePayment to Cash, weightKg and material to 'random'", () => {
  const c = loadConfig(undefined, {})
  assert.equal(c.run.slot, 'Evening')
  assert.equal(c.run.executivePayment, 'Cash')
  assert.equal(c.run.weightKg, 'random')
  assert.equal(c.run.material, 'random')
})

test('loadConfig merges a config file over the defaults', async () => {
  const { writeFileSync, mkdtempSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(join(tmpdir(), 'qa-cfg-'))
  const p = join(dir, 'c.json')
  writeFileSync(p, JSON.stringify({ city: { name: 'Kadapa' }, run: { slot: 'Morning' } }))
  const c = loadConfig(p, {})
  assert.equal(c.city.name, 'Kadapa')
  assert.equal(c.run.slot, 'Morning')
  assert.equal(c.run.weightKg, 'random')
})

test('validateConfig reports each missing secret by variable name', () => {
  const c = loadConfig(undefined, {})
  c.personas.subAdmin = { email: 's@x.in', role: 'Rayachoti-admin' }
  const errs = validateConfig(c, {})
  for (const name of [
    'ECOCREW_SUPERADMIN_PASSWORD',
    'ECOCREW_SUBADMIN_PASSWORD',
    'ECOCREW_CUSTOMER_OTP',
    'ECOCREW_EXECUTIVE_PASSWORD',
    'ECOCREW_MANAGER_PASSWORD'
  ]) {
    assert.ok(errs.includes(`${name} is not set`), `expected "${name} is not set" in ${JSON.stringify(errs)}`)
  }
})

test('validateConfig does not require the sub-admin secret when there is no sub-admin persona', () => {
  const c = loadConfig(undefined, {})
  c.personas.subAdmin = null
  const { ECOCREW_SUBADMIN_PASSWORD, ...env } = FULL_ENV
  assert.deepEqual(validateConfig(c, env), [])
})

test("validateConfig rejects customerPayout 'Cash'", () => {
  const c = loadConfig(undefined, {})
  c.personas.subAdmin = null
  c.run.customerPayout = 'Cash'
  const errs = validateConfig(c, FULL_ENV)
  assert.ok(errs.some((e) => e.includes('Donation or UPI')), JSON.stringify(errs))
})

test('loadConfig never returns a password field', () => {
  const c = loadConfig(undefined, FULL_ENV)
  const json = JSON.stringify(c)
  for (const v of Object.values(FULL_ENV)) assert.ok(!json.includes(v), `config leaked ${v}`)
})

test('loadConfig shows the browser window by default so testers can watch the admin panel', () => {
  assert.equal(loadConfig(undefined, {}).run.showBrowser, true)
})

test('loadConfig turns network recording on by default with a 3 s slow threshold', () => {
  const n = loadConfig(undefined, {}).run.network
  assert.equal(n.enabled, true)
  assert.equal(n.slowMs, 3000)
  assert.ok(Array.isArray(n.knownSlow))
})

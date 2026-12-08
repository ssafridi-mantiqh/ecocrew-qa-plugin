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

test('there is no default target: adminUrl and apiBase are empty until set', () => {
  const c = loadConfig(undefined, {})
  assert.equal(c.env.adminUrl, '')
  assert.equal(c.env.apiBase, '')
})

test('loadConfig reads the target and login identifiers from env, over the config file; passwords stay out', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const p = `${mkdtempSync(`${tmpdir()}/cfg-`)}/c.json`
  writeFileSync(p, JSON.stringify({ env: { adminUrl: 'https://old.sandbox.in' }, city: { name: 'Pune' }, customer: { mobile: '9000000009', group: 'G1' } }))
  const env = {
    ECOCREW_ADMIN_URL: 'https://new.staging.in/', ECOCREW_API_BASE: 'https://api.staging.in/', ECOCREW_CITY: 'Bengaluru',
    ECOCREW_SUPERADMIN_EMAIL: 'sa@x.in', ECOCREW_SUBADMIN_EMAIL: 'sub@x.in', ECOCREW_SUBADMIN_ROLE: 'City admin',
    ECOCREW_CUSTOMER_MOBILE: '9000000001', ECOCREW_EXECUTIVE_MOBILE: '9000000002', ECOCREW_MANAGER_MOBILE: '9000000003', ...FULL_ENV
  }
  const c = loadConfig(p, env)
  assert.deepEqual([c.env.adminUrl, c.env.apiBase, c.city.name], ['https://new.staging.in', 'https://api.staging.in', 'Bengaluru'])
  assert.equal(c.personas.superAdmin.email, 'sa@x.in')
  assert.deepEqual(c.personas.subAdmin, { email: 'sub@x.in', role: 'City admin' })
  assert.deepEqual([c.customer.mobile, c.customer.group, c.executive.mobile, c.manager.mobile], ['9000000001', 'G1', '9000000002', '9000000003'])
  assert.doesNotMatch(JSON.stringify(c), /pass-xyz|4321/)
  // an empty variable leaves the file value alone
  assert.equal(loadConfig(p, { ECOCREW_ADMIN_URL: '' }).env.adminUrl, 'https://old.sandbox.in')
})

test('missingTarget names the .env variable to set; null once URL and Super Admin email are set', async () => {
  const { missingTarget } = await import('../src/config.mjs')
  assert.match(missingTarget(loadConfig(undefined, {})), /ECOCREW_ADMIN_URL.*~\/\.ecocrew-qa\/\.env.*ecocrew setup/)
  assert.match(missingTarget(loadConfig(undefined, { ECOCREW_ADMIN_URL: 'https://x.sandbox.in' })), /ECOCREW_SUPERADMIN_EMAIL/)
  assert.equal(missingTarget(loadConfig(undefined, { ECOCREW_ADMIN_URL: 'https://x.sandbox.in', ECOCREW_SUPERADMIN_EMAIL: 'a@x.in' })), null)
})

test('ecocrew test <module> with no admin URL anywhere stops at once with the fix, never a sandbox', async () => {
  const { spawnSync } = await import('node:child_process')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { fileURLToPath } = await import('node:url')
  const home = mkdtempSync(`${tmpdir()}/notarget-`)
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ECOCREW_')))
  // cwd is the empty home too, so a developer's ./.env in the checkout is not picked up
  const r = spawnSync('node', [fileURLToPath(new URL('../bin/ecocrew-qa.mjs', import.meta.url)), 'test', 'businesses'], { cwd: home, encoding: 'utf8', env: { ...env, ECOCREW_QA_HOME: home } })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /Cannot start: No admin URL is set.*ECOCREW_ADMIN_URL/)
  assert.doesNotMatch(r.stdout + r.stderr, /sandbox/)
})

test('setup with no URL saves nothing silently: it warns that a URL is still needed', async () => {
  const { parseSetupArgs } = await import('../src/interview.mjs')
  assert.match(parseSetupArgs(['setup', '--email', 'a@x.in'], null).warnings[0], /No admin URL.*ECOCREW_ADMIN_URL/)
})

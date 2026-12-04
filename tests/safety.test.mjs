import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isProductionLike, assertDataChangesAllowed, applyOverrides, assertApiBaseAllowed, compareApiBase } from '../src/safety.mjs'
import { loadConfig } from '../src/config.mjs'

test('isProductionLike treats sandbox, staging, test, dev, preview and localhost hosts as safe and anything else as production', () => {
  for (const u of ['https://ecocrew-sandbox.mantiqh.in', 'https://staging.ecocrew.in', 'https://ecocrew-test.x.in', 'https://dev.x.in', 'https://pr-12-preview.x.in', 'http://localhost:3000', 'https://stage.x.in']) assert.equal(isProductionLike(u), false, u)
  for (const u of ['https://admin.ecocrew.in', 'https://ecocrew.in', 'https://app.example.com']) assert.equal(isProductionLike(u), true, u)
})

test('isProductionLike treats an unparseable url as production (fail safe)', () => {
  assert.equal(isProductionLike('not a url'), true)
})

const cfg = (url) => { const c = loadConfig(undefined, {}); c.env.adminUrl = url; return c }

test('assertDataChangesAllowed refuses a data-changing run on a production-like url and says how to override', () => {
  assert.throws(() => assertDataChangesAllowed(cfg('https://admin.ecocrew.in'), { changesData: true }), /production.*--allow-production-writes/i)
})

test('assertDataChangesAllowed lets read-only runs and sandbox runs through, and honours the explicit override', () => {
  assert.doesNotThrow(() => assertDataChangesAllowed(cfg('https://admin.ecocrew.in'), { changesData: false }))
  assert.doesNotThrow(() => assertDataChangesAllowed(cfg('https://ecocrew-sandbox.mantiqh.in'), { changesData: true }))
  assert.doesNotThrow(() => assertDataChangesAllowed(cfg('https://admin.ecocrew.in'), { changesData: true, allowProduction: true }))
})

test('applyOverrides sets the admin url and api base from --url and --api without touching the saved config', () => {
  const c = cfg('https://old.sandbox.in')
  const out = applyOverrides(c, ['chains', 'run', '--url', 'https://pr-7-preview.x.in/', '--api', 'https://api.x.in/preview/'])
  assert.equal(out.env.adminUrl, 'https://pr-7-preview.x.in')
  assert.equal(out.env.apiBase, 'https://api.x.in/preview')
  assert.equal(c.env.adminUrl, 'https://old.sandbox.in')
})

test('applyOverrides accepts --url alone: the API base is cleared so the session detects it', () => {
  const out = applyOverrides(cfg('https://a.sandbox.in'), ['--url', 'https://b.sandbox.in/'])
  assert.equal(out.env.adminUrl, 'https://b.sandbox.in')
  assert.equal(out.env.apiBase, '')
})

test('applyOverrides resolves --env from named environments, and --url/--api still win over it', () => {
  const c = cfg('https://a.sandbox.in')
  c.environments = { uat: { adminUrl: 'https://uat.x.in', apiBase: 'https://api.x.in/uat' } }
  const out = applyOverrides(c, ['--env', 'uat'])
  assert.deepEqual([out.env.adminUrl, out.env.apiBase], ['https://uat.x.in', 'https://api.x.in/uat'])
  assert.equal(applyOverrides(c, ['--env', 'uat', '--api', 'https://other/api']).env.apiBase, 'https://other/api')
  assert.throws(() => applyOverrides(c, ['--env', 'nope']), /Unknown environment "nope".*uat/)
})

test('an environment without apiBase leaves it empty for detection', () => {
  const c = cfg('https://a.sandbox.in')
  c.environments = { pr: { adminUrl: 'https://pr-9-preview.x.in' } }
  assert.equal(applyOverrides(c, ['--env', 'pr']).env.apiBase, '')
})

test('isProductionLike matches whole words only: latest, developer and contest in a host do not make it safe', () => {
  for (const u of ['https://latest.ecocrew.in', 'https://developer.ecocrew.in', 'https://contest.ecocrew.in']) assert.equal(isProductionLike(u), true, u)
})

test('assertApiBaseAllowed re-checks the DETECTED API base: a sandbox-looking admin on a production API is refused for data changes', () => {
  assert.throws(() => assertApiBaseAllowed('https://api.ecocrew.in', { changesData: true }), /API.*production/i)
  assert.doesNotThrow(() => assertApiBaseAllowed('https://api.ecocrew.in', { changesData: false }))
  assert.doesNotThrow(() => assertApiBaseAllowed('https://api.ecocrew.in', { changesData: true, allowProduction: true }))
  assert.doesNotThrow(() => assertApiBaseAllowed('https://ecocrew.mantiqh.in/sandbox', { changesData: true }), 'the sandbox word may sit in the path')
  assert.doesNotThrow(() => assertApiBaseAllowed('', { changesData: true }), 'nothing detected yet: nothing to judge')
})

test('compareApiBase reports a configured base that differs from the detected one, and stays quiet otherwise', () => {
  assert.equal(compareApiBase('https://a/x', 'https://a/x/'), null)
  assert.equal(compareApiBase('', 'https://a/x'), null)
  assert.match(compareApiBase('https://a/sandbox', 'https://a'), /configured.*https:\/\/a\/sandbox.*detected.*https:\/\/a/i)
})

test('--city picks the city for one run and leaves the rest of the config alone', () => {
  const base = { city: { name: 'Kadapa' }, env: { adminUrl: 'https://a.example', apiBase: '' }, customer: { mobile: '1' } }
  const out = applyOverrides(base, ['chains', 'run', '--city', 'Pune'])
  assert.equal(out.city.name, 'Pune')
  assert.equal(base.city.name, 'Kadapa', 'the original config is not changed')
  assert.equal(out.customer.mobile, '1')
  assert.equal(applyOverrides(base, ['chains', 'run']).city.name, 'Kadapa')
})

test('--cancel-on-stop turns on cancelOnStop for that run only', () => {
  const base = { env: {}, run: { weightKg: 'random' } }
  assert.equal(applyOverrides(base, ['run', 'b2c', '--cancel-on-stop']).run.cancelOnStop, true)
  assert.equal(applyOverrides(base, ['run', 'b2c']).run.cancelOnStop, undefined)
  assert.equal(base.run.cancelOnStop, undefined)
})

test('payment variant flags set the run options and reject unknown values', async () => {
  const { applyOverrides } = await import('../src/safety.mjs')
  const { loadConfig } = await import('../src/config.mjs')
  const c = loadConfig(undefined, {})
  const o = applyOverrides(c, ['run', 'b2c', '--executive-payment', 'UPI', '--payout', 'UPI', '--cancel-on-stop'])
  assert.equal(o.run.executivePayment, 'UPI')
  assert.equal(o.run.customerPayout, 'UPI')
  assert.equal(o.run.cancelOnStop, true)
  assert.equal(c.run.executivePayment, 'Cash')
  assert.throws(() => applyOverrides(c, ['--payout', 'Cash']), /Donation or UPI/)
  assert.throws(() => applyOverrides(c, ['--executive-payment', 'Bitcoin']), /Cash, UPI or Donation/)
})

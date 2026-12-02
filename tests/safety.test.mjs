import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isProductionLike, assertDataChangesAllowed, applyOverrides } from '../src/safety.mjs'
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

test('applyOverrides refuses --url without --api, because the API host cannot be guessed', () => {
  assert.throws(() => applyOverrides(cfg('https://a.sandbox.in'), ['--url', 'https://b.sandbox.in']), /--api/)
})

test('isProductionLike matches whole words only: latest, developer and contest in a host do not make it safe', () => {
  for (const u of ['https://latest.ecocrew.in', 'https://developer.ecocrew.in', 'https://contest.ecocrew.in']) assert.equal(isProductionLike(u), true, u)
})

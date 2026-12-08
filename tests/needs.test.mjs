import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkRequirements } from '../src/needs.mjs'
import { loadConfig } from '../src/config.mjs'

const cfg = () => { const c = loadConfig(undefined, { ECOCREW_ADMIN_URL: 'https://x.sandbox.in', ECOCREW_SUPERADMIN_EMAIL: 'a@x.in' }); c.personas.subAdmin = null; return c }
const chain = (id, needs, steps = []) => ({ id, title: id, connects: ['roles'], needs: { personas: ['superAdmin'], ...needs }, steps })
const ENV = { ECOCREW_SUPERADMIN_PASSWORD: 'x' }

test('a read-only Super Admin chain is ready with just the Super Admin password', () => {
  const [r] = checkRequirements({ chains: [chain('a', {})], config: cfg(), env: ENV })
  assert.deepEqual([r.id, r.status, r.missing], ['a', 'ready', []])
})

test('an unconfigured persona is skipped with the way to enable it', () => {
  const [r] = checkRequirements({ chains: [chain('a', { personas: ['superAdmin', 'subAdmin'] })], config: cfg(), env: ENV })
  assert.equal(r.status, 'skipped')
  assert.match(r.missing[0].what, /subAdmin/)
  assert.match(r.missing[0].fix, /ECOCREW_SUBADMIN_EMAIL.*bootstrap --only subadmin/)
})

test('phone chains list each missing mobile, secret and device item; Super Admin alone cannot run them', () => {
  const [r] = checkRequirements({ chains: [chain('p', { phone: ['customer', 'executive'] })], config: cfg(), env: ENV })
  assert.equal(r.status, 'blocked')
  const text = r.missing.map((m) => m.what).join(' | ')
  for (const w of ['customer.mobile', 'ECOCREW_CUSTOMER_OTP', 'executive.mobile', 'ECOCREW_EXECUTIVE_PASSWORD']) assert.match(text, new RegExp(w.replace('.', '\\.')))
})

test('{{group}} not configured is a question for a person, not a block; {{comparisonCity}} is found automatically', () => {
  const steps = [{ admin: 'superAdmin', do: 'x', args: { g: '{{group}}', c: '{{comparisonCity}}' } }]
  const [r] = checkRequirements({ chains: [chain('g', {}, steps)], config: cfg(), env: ENV })
  assert.equal(r.status, 'ready')
  assert.deepEqual(r.ask.map((a) => a.what), ['customer.group'])
})

test('mutating chains are flagged so the one confirmation is expected', () => {
  const [r] = checkRequirements({ chains: [chain('m', { mutates: true })], config: cfg(), env: ENV })
  assert.equal(r.mutates, true)
})

test('a saved session satisfies a persona login without its password', async () => {
  const { checkRequirements } = await import('../src/needs.mjs')
  const { loadConfig } = await import('../src/config.mjs')
  const chain = { id: 'x', steps: [], cleanup: [], needs: { personas: ['superAdmin'], phone: [] } }
  const config = loadConfig(undefined, { ECOCREW_ADMIN_URL: 'https://x.sandbox.in', ECOCREW_SUPERADMIN_EMAIL: 'a@x.in' })
  assert.equal(checkRequirements({ chains: [chain], config, env: {} })[0].status, 'blocked')
  assert.equal(checkRequirements({ chains: [chain], config, env: {}, hasSession: () => true })[0].status, 'ready')
})

test('never ready without an admin URL or a Super Admin email, whatever else is set', () => {
  for (const unset of [['env', 'adminUrl'], ['personas', 'superAdmin']]) {
    const c = cfg()
    c[unset[0]] = { ...c[unset[0]], [unset[1]]: unset[1] === 'adminUrl' ? '' : { email: '' } }
    const [r] = checkRequirements({ chains: [chain('a', {})], config: c, env: ENV })
    assert.equal(r.status, 'blocked')
    assert.match(r.missing.map((m) => m.what).join(), unset[1] === 'adminUrl' ? /ECOCREW_ADMIN_URL/ : /ECOCREW_SUPERADMIN_EMAIL/)
  }
})

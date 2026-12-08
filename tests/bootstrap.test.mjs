import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planBootstrap, upsertEnv, parseOnly, loginStatus, makeBootstrapData, fillManagerForm, fillAdminForm } from '../src/admin/bootstrap.mjs'

test('planBootstrap lists only the logins that are missing, executive and manager before the franchise admin', () => {
  assert.deepEqual(planBootstrap({ executive: false, manager: false, subAdmin: false }).map((p) => p.kind), ['executive', 'manager', 'subAdmin'])
  assert.deepEqual(planBootstrap({ executive: true, manager: false, subAdmin: true }).map((p) => p.kind), ['manager'])
  assert.deepEqual(planBootstrap({ executive: true, manager: true, subAdmin: true }), [])
})

test('upsertEnv never overwrites a set value, fills an empty KEY= in place, appends new keys and keeps every other line', () => {
  const before = '# note\nA=1\nECOCREW_MANAGER_PASSWORD=old\nECOCREW_MANAGER_MOBILE=\nB=2\n'
  const after = upsertEnv(before, { ECOCREW_MANAGER_PASSWORD: 'new', ECOCREW_MANAGER_MOBILE: '900', ECOCREW_SUBADMIN_EMAIL: 'qa@example.com' })
  assert.equal(after, '# note\nA=1\nECOCREW_MANAGER_PASSWORD=old\nECOCREW_MANAGER_MOBILE=900\nB=2\nECOCREW_SUBADMIN_EMAIL=qa@example.com\n')
  assert.equal(upsertEnv('', { X: '1' }), 'X=1\n')
})

test('planBootstrap --only limits the plan to the kinds named; parseOnly accepts subadmin and refuses unknown names', () => {
  const none = { executive: false, manager: false, subAdmin: false }
  assert.deepEqual(planBootstrap(none, parseOnly('subadmin,manager')).map((p) => p.kind), ['manager', 'subAdmin'])
  assert.deepEqual(planBootstrap({ ...none, manager: true }, ['manager']), [])
  assert.equal(parseOnly(null), null)
  assert.throws(() => parseOnly('customer'), /executive, manager or subadmin/)
})

test('loginStatus: id and password is ready, one of them is partial (left alone), neither is missing', () => {
  const config = { executive: { mobile: '9000000001' }, manager: { mobile: '' }, personas: { subAdmin: null } }
  assert.deepEqual(loginStatus(config, { ECOCREW_EXECUTIVE_PASSWORD: 'p', ECOCREW_MANAGER_PASSWORD: 'q' }), { executive: 'ready', manager: 'partial', subAdmin: 'missing' })
})

test('makeBootstrapData gives recognisable QA data and a password with upper, lower and digits', () => {
  const d = makeBootstrapData('run-1-abc123', { city: 'Bengaluru' })
  assert.match(d.mobile, /^90000\d{5}$/)
  assert.match(d.password, /[A-Z]/); assert.match(d.password, /[a-z]/); assert.match(d.password, /\d/)
  assert.match(d.managerName, /^QA /)
  assert.match(d.adminEmail, /^qa-.*@example\.com$/)
})

function recorder() {
  const log = []
  const el = (name) => ({
    click: async () => log.push(`click ${name}`), fill: async (v) => log.push(`fill ${name}`), setInputFiles: async () => log.push(`file ${name}`),
    getByText: (t) => el(t), getByRole: (r, o) => el(`${r}:${o.name}`), locator: (s) => el(s), first: () => el(name), last: () => el(name), nth: (n) => el(`${name}#${n}`),
    count: async () => 1, waitFor: async () => {}
  })
  const page = { ...el('page'), waitForTimeout: async () => {}, waitForResponse: async (pred) => ({ status: () => 201, request: () => ({ method: () => 'POST' }), url: () => 'https://x/warehouse-manager' }), keyboard: { press: async () => {} }, url: () => 'https://x/p' }
  return { log, s: { goto: async (p) => log.push(`goto ${p}`), page, waitForResponse: async (_p, action) => { await action(); return { status: () => 201 } } } }
}

test('fillManagerForm fills the manager form, uploads both files and saves once', async () => {
  const { log, s } = recorder()
  const d = makeBootstrapData('run-1-abc', { city: 'Bengaluru' })
  await fillManagerForm(s, d, { warehouse: 'Whitefield', png: '/tmp/x.png' })
  assert.equal(log[0], 'goto /warehouse-and-manager/manager-add-edit')
  assert.equal(log.filter((l) => l === 'click button:SAVE').length, 1)
  assert.equal(log.filter((l) => l.startsWith('file ')).length, 2)
  assert.ok(log.some((l) => l.includes('addEditWarehouseManagerForm_password')))
})

test('fillAdminForm picks the role and city, uploads an ID proof and saves once', async () => {
  const { log, s } = recorder()
  const d = makeBootstrapData('run-1-abc', { city: 'Bengaluru' })
  await fillAdminForm(s, d, { role: 'Pune-sub-admin', city: 'Bengaluru', png: '/tmp/x.png' })
  assert.ok(log.includes('click Pune-sub-admin'))
  assert.ok(log.includes('click Bengaluru'))
  assert.equal(log.filter((l) => l.startsWith('file ')).length, 1)
  assert.equal(log.filter((l) => l === 'click button:Save').length, 1)
})

import { runBootstrap } from '../src/admin/bootstrap.mjs'

test('runBootstrap creates each planned login with its own mobile and returns the secrets for .env', async () => {
  const seen = []
  const deps = {
    png: () => '/tmp/x.png',
    fillExecutive: async (_s, d) => seen.push(['executive', d.mobile]),
    fillManager: async (_s, d, o) => seen.push(['manager', d.mobile, o.warehouse]),
    fillAdmin: async (_s, d, o) => seen.push(['subAdmin', d.adminEmail, o.role, o.city])
  }
  const r = await runBootstrap({}, [{ kind: 'executive' }, { kind: 'manager' }, { kind: 'subAdmin' }], { city: 'Bengaluru', warehouse: 'Whitefield', adminRole: 'Pune-sub-admin', runId: 'run-1-xyz', deps })
  assert.deepEqual(r.created, ['executive', 'manager', 'subAdmin'])
  assert.notEqual(seen[0][1], seen[1][1])
  assert.deepEqual(seen[1].slice(2), ['Whitefield'])
  assert.deepEqual(seen[2].slice(2), ['Pune-sub-admin', 'Bengaluru'])
  for (const k of ['ECOCREW_EXECUTIVE_MOBILE', 'ECOCREW_EXECUTIVE_PASSWORD', 'ECOCREW_MANAGER_MOBILE', 'ECOCREW_MANAGER_PASSWORD', 'ECOCREW_SUBADMIN_EMAIL', 'ECOCREW_SUBADMIN_ROLE', 'ECOCREW_SUBADMIN_PASSWORD']) assert.ok(r.env[k], k)
})

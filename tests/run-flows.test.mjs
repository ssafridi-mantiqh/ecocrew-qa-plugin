import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { loadChains, MODULES } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { FLOW_NAMES, WEB_FLOWS, chainsForFlow, formatFlowMenu, isWebFlow, selectForTest } from '../src/chains/flows.mjs'

const chains = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)

test('every web flow selects at least one chain by default, and none that need a phone or change data', () => {
  for (const flow of Object.keys(WEB_FLOWS)) {
    const picked = chainsForFlow(chains, flow)
    assert.ok(picked.length > 0, flow)
    for (const c of picked) assert.ok(!(c.needs.phone ?? []).length && !c.needs.mutates, `${flow}: ${c.id}`)
  }
})

test('pincodes is the serviceability suite, web only unless --with-phone', () => {
  const web = chainsForFlow(chains, 'pincodes').map((c) => c.id)
  const full = chainsForFlow(chains, 'pincodes', { withPhone: true }).map((c) => c.id)
  assert.ok(web.every((id) => id.startsWith('serviceability-')))
  assert.ok(full.length > web.length)
  assert.ok(full.includes('serviceability-user-app-matches-map'))
})

test('modules map to their chains and all is run-all', () => {
  assert.ok(chainsForFlow(chains, 'settlements').every((c) => c.connects.includes('settlements')))
  assert.ok(chainsForFlow(chains, 'ecostore').every((c) => c.tags.includes('ecostore')))
  assert.ok(chainsForFlow(chains, 'roles').some((c) => c.id === 'role-to-visible-modules'))
  const all = chainsForFlow(chains, 'all')
  assert.ok(all.length > 30 && all.every((c) => !c.needs.mutates))
})

test('--with-changes adds data-changing chains of a flow', () => {
  const base = chainsForFlow(chains, 'groups').length
  assert.ok(chainsForFlow(chains, 'groups', { withChanges: true, withPhone: true }).length > base)
})

test('an unknown flow, or one with nothing to run, says why', () => {
  assert.throws(() => chainsForFlow(chains, 'nope'), /Unknown flow "nope".*groups/)
  assert.throws(() => chainsForFlow([], 'groups'), /No journeys yet|No chain/)
})

test('selectForTest reads a module, --id or --tag, and refuses the rest with the fix', () => {
  const web = selectForTest(chains, ['test', 'pincodes'])
  assert.equal(web.label, 'pincodes')
  assert.deepEqual(web.picked.map((c) => c.id), chainsForFlow(chains, 'pincodes').map((c) => c.id))
  assert.ok(selectForTest(chains, ['test', 'pincodes', '--with-phone']).picked.length > web.picked.length)
  const one = selectForTest(chains, ['test', '--id', 'serviceability-user-app-matches-map'])
  assert.deepEqual(one.picked.map((c) => c.id), ['serviceability-user-app-matches-map'], 'a named check runs even when it needs a phone')
  assert.ok(selectForTest(chains, ['test', '--tag', 'settlements']).picked.every((c) => c.tags.includes('settlements')))
  assert.throws(() => selectForTest(chains, ['test', 'x']), /Unknown module "x".*ecocrew list/)
  assert.throws(() => selectForTest(chains, ['test', 'b2c']), /ecocrew order b2c/)
  assert.throws(() => selectForTest(chains, ['test', 'roles', '--id', 'x']), /not both/)
  assert.throws(() => selectForTest(chains, ['test']), /Say what to test/)
  assert.ok(isWebFlow('all') && !isWebFlow('b2c'))
})

test('the list names every flow without numbers, orders apart from modules', () => {
  const menu = formatFlowMenu()
  for (const n of FLOW_NAMES) assert.ok(menu.split('\n').some((l) => l.trim().split(/\s+/)[0] === n), n)
  assert.doesNotMatch(menu, /^\s*\d+\. /m)
  assert.ok(menu.indexOf('ecocrew order') < menu.indexOf('ecocrew test'))
})

test('a module flow never contains an audit chain; audit is its own flow; all is every journey', () => {
  const audits = new Set(chains.filter((c) => c.kind === 'audit').map((c) => c.id))
  for (const flow of Object.keys(WEB_FLOWS).filter((f) => f !== 'audit')) assert.ok(chainsForFlow(chains, flow).every((c) => !audits.has(c.id)), flow)
  assert.ok(chainsForFlow(chains, 'all').every((c) => !audits.has(c.id)))
  const audit = chainsForFlow(chains, 'audit').map((c) => c.id)
  assert.ok(audit.length >= 8 && audit.every((id) => audits.has(id)))
  // these open forms all over the admin: `test dashboard` and `test orders` once ran them and crawled the Eco store
  const numeric = ['city-coordinates-reject-blank', 'numeric-fields-known-defects', 'numeric-fields-reject-invalid']
  assert.ok(numeric.every((id) => audit.includes(id)))
  for (const id of numeric) assert.ok(!chains.find((c) => c.id === id).connects.some((m) => ['dashboard', 'orders'].includes(m)), id)
  assert.equal(chainsForFlow(chains, 'executives').length, 3) // read-only journeys (master-lists-match-api included); the 3 data-changing ones need --with-changes
  assert.equal(chainsForFlow(chains, 'executives', { withChanges: true }).length, 6) // new-executive-to-login also needs --with-phone
})

test('every module flow names a known module, and the re-tagged modules have their own flow', () => {
  for (const [name, f] of Object.entries(WEB_FLOWS)) if (f.module) assert.ok(MODULES.includes(f.module), name)
  for (const name of ['orders', 'b2b-orders', 'configuration', 'cancel-reasons', 'customer-issues', 'cities', 'dashboard', 'managers', 'ngos', 'stock']) assert.ok(Object.hasOwn(WEB_FLOWS, name), name)
  assert.ok(chainsForFlow(chains, 'b2b-orders').every((c) => c.id.startsWith('b2b-')))
})

test('several modules in one run: their chains merged once, unknown names refused', () => {
  assert.ok(isWebFlow('dashboard,orders') && isWebFlow(' dashboard , orders ') && !isWebFlow('dashboard,b2c') && !isWebFlow(''))
  const both = chainsForFlow(chains, 'dashboard,orders').map((c) => c.id)
  const one = new Set([...chainsForFlow(chains, 'dashboard'), ...chainsForFlow(chains, 'orders')].map((c) => c.id))
  assert.deepEqual(new Set(both), one)
  assert.equal(both.length, one.size) // a chain in both modules runs once
  assert.throws(() => chainsForFlow(chains, 'dashboard,nope'), /Unknown flow "nope"/)
  assert.equal(selectForTest(chains, ['test', 'dashboard,orders']).label, 'dashboard,orders')
})

test('a flow name with a stray comma or spaces is the same flow', () => {
  const ids = (f) => chainsForFlow(chains, f).map((c) => c.id).sort()
  assert.ok(isWebFlow('dashboard,') && isWebFlow(' dashboard '))
  assert.deepEqual(ids('dashboard,'), ids('dashboard'))
  assert.deepEqual(ids(' dashboard '), ids('dashboard'))
})

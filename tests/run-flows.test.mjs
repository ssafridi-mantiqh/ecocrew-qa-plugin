import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { loadChains, MODULES } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { FLOW_NAMES, WEB_FLOWS, chainsForFlow, formatFlowMenu, isWebFlow, parseFlowArgs, pickFlow } from '../src/chains/flows.mjs'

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

test('parseFlowArgs reads the flags and refuses unknown flows', () => {
  assert.deepEqual(parseFlowArgs(['run', 'pincodes', '--with-phone', '--yes']), { action: 'run-flow', flow: 'pincodes', module: null, tag: null, id: null, yes: true, resume: null, withPhone: true, withChanges: false })
  assert.throws(() => parseFlowArgs(['run', 'x']), /Unknown flow/)
  assert.ok(isWebFlow('all') && !isWebFlow('b2c'))
})

test('the menu numbers every flow and a typed number or name picks it', () => {
  const menu = formatFlowMenu()
  FLOW_NAMES.forEach((n, i) => assert.match(menu, new RegExp(`\\b${i + 1}\\. ${n}\\b`)))
  assert.equal(pickFlow('1'), 'b2c')
  assert.equal(pickFlow(' Roles '), 'roles')
  assert.equal(pickFlow(String(FLOW_NAMES.length)), 'all')
  assert.equal(pickFlow('0'), null)
  assert.equal(pickFlow('99'), null)
  assert.equal(pickFlow(''), null)
})

test('a module flow never contains an audit chain; audit is its own flow; all is every journey', () => {
  const audits = new Set(chains.filter((c) => c.kind === 'audit').map((c) => c.id))
  for (const flow of Object.keys(WEB_FLOWS).filter((f) => f !== 'audit')) assert.ok(chainsForFlow(chains, flow).every((c) => !audits.has(c.id)), flow)
  assert.ok(chainsForFlow(chains, 'all').every((c) => !audits.has(c.id)))
  const audit = chainsForFlow(chains, 'audit').map((c) => c.id)
  assert.ok(audit.length >= 8 && audit.every((id) => audits.has(id)))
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
  assert.equal(parseFlowArgs(['run', 'dashboard,orders']).flow, 'dashboard,orders')
})

test('a flow name with a stray comma or spaces is the same flow', () => {
  const ids = (f) => chainsForFlow(chains, f).map((c) => c.id).sort()
  assert.ok(isWebFlow('dashboard,') && isWebFlow(' dashboard '))
  assert.deepEqual(ids('dashboard,'), ids('dashboard'))
  assert.deepEqual(ids(' dashboard '), ids('dashboard'))
})

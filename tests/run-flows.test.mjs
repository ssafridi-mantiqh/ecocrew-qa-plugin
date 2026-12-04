import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { loadChains } from '../src/chains/load.mjs'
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
  assert.throws(() => chainsForFlow([], 'groups'), /No chains yet|No chain/)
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

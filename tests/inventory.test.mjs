import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildInventory, renderInventory } from '../src/registry/inventory.mjs'
import { buildCoverage } from '../src/coverage.mjs'

const routes = { Dashboard: '/dashboard', 'User list': '/users/list-users', Slots: '/time-slots' }

test('sidebar labels missing from routes.json are listed as not tested yet, per persona', () => {
  const inv = buildInventory({ sidebars: { superAdmin: ['Dashboard', 'User list', 'Brand New Module'], subAdmin: ['Dashboard'] }, routes })
  assert.deepEqual(inv.personas.superAdmin.untested, ['Brand New Module'])
  assert.deepEqual(inv.personas.subAdmin.untested, [])
  assert.deepEqual(inv.personas.subAdmin.notVisible.sort(), ['Slots', 'User list'])
})

test('the snapshot is context only: nothing in the inventory can fail a run, and it never compares with a previous run', () => {
  const inv = buildInventory({ sidebars: { superAdmin: ['Dashboard'] }, routes })
  assert.equal(inv.verdict, undefined)
  assert.ok(!('previous' in inv))
  const md = renderInventory(inv)
  assert.match(md, /state changes between runs are expected/i)
  assert.match(md, /superAdmin: 1 sidebar entries/)
})

test('a persona whose sidebar could not be read is reported, not guessed', () => {
  const inv = buildInventory({ sidebars: { superAdmin: null }, routes })
  assert.match(renderInventory(inv), /could not be read/)
})

const chains = [
  { id: 'a', connects: ['roles', 'orders'], needs: { personas: ['superAdmin'] }, tags: ['rbac'] },
  { id: 'b', connects: ['orders'], needs: { personas: ['superAdmin', 'subAdmin'] } }
]

test('coverage matrix marks every module with the chains that touched it, skips with reasons and gaps explicitly', () => {
  const md = buildCoverage({ chains, results: [{ chain: 'a', result: 'pass' }, { chain: 'b', result: 'skipped' }], skipped: [{ id: 'b', reason: 'needs subAdmin, which is not configured' }], modules: ['roles', 'orders', 'stock'] })
  assert.match(md, /\| roles \| a: pass \|/)
  assert.match(md, /\| orders \| a: pass; b: skipped \(needs subAdmin/)
  assert.match(md, /\| stock \| no chain covers this module \|/)
})

test('group headings (parents that only expand a submenu) are not reported as untested modules', () => {
  const inv = buildInventory({ sidebars: { superAdmin: ['Dashboard', 'Users', 'Brand New Module'] }, groups: { superAdmin: ['Users'] }, routes })
  assert.deepEqual(inv.personas.superAdmin.untested, ['Brand New Module'])
  assert.deepEqual(inv.personas.superAdmin.groups, ['Users'])
})

test('external portals (such as Customer issues) are not in-app routes and are not reported as untested', () => {
  const inv = buildInventory({ sidebars: { superAdmin: ['Dashboard', 'Customer issues', 'Brand New Module'] }, routes, external: ['Customer issues'] })
  assert.deepEqual(inv.personas.superAdmin.untested, ['Brand New Module'])
  assert.deepEqual(inv.personas.superAdmin.external, ['Customer issues'])
  assert.match(renderInventory(inv), /external portals.*Customer issues/i)
})

test('coverage.md says how many Web Admin modules the journeys on this run cover; audits and phone apps do not count', () => {
  const md = buildCoverage({ chains: [{ id: 'j', kind: 'journey', connects: ['roles', 'user-app'] }, { id: 'a', kind: 'audit', connects: ['stock'] }], results: [], modules: ['roles', 'stock', 'cities', 'user-app'] })
  assert.match(md, /Journeys on this run cover 1 of 3 Web Admin modules \(33%\)/)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseChainsArgs, selectChains, formatModuleMap, formatChainList } from '../src/chains/cli.mjs'

const chains = [
  { id: 'ratecard-to-pickup-app', kind: 'journey', title: 'Rate card items are pickable', connects: ['rate-card', 'pickup-app'], needs: { personas: ['superAdmin'], phone: ['executive'], mutates: false } },
  { id: 'role-to-visible-modules', kind: 'journey', title: 'Role matches sidebar', connects: ['roles'], needs: { personas: ['superAdmin', 'subAdmin'], mutates: false } }
]

test('parseChainsArgs reads the action and flags', () => {
  assert.deepEqual(parseChainsArgs(['chains', 'run', '--module', 'rate-card', '--yes']), { action: 'run', module: 'rate-card', tag: null, id: null, yes: true, resume: null })
  assert.deepEqual(parseChainsArgs(['chains', 'run', '--id', 'x', '--resume', 'run-1']), { action: 'run', module: null, tag: null, id: 'x', yes: false, resume: 'run-1' })
  assert.equal(parseChainsArgs(['chains', 'list']).action, 'list')
  assert.equal(parseChainsArgs(['chains', 'map']).action, 'map')
})

test('parseChainsArgs rejects an unknown action with the usage line', () => {
  assert.throws(() => parseChainsArgs(['chains', 'fly']), /Usage: ecocrew chains/)
  assert.throws(() => parseChainsArgs(['chains']), /Usage: ecocrew chains/)
})

test('selectChains picks by module or by id, and everything when neither is given', () => {
  assert.deepEqual(selectChains(chains, { module: 'rate-card' }).map((c) => c.id), ['ratecard-to-pickup-app'])
  assert.deepEqual(selectChains(chains, { id: 'role-to-visible-modules' }).map((c) => c.id), ['role-to-visible-modules'])
  assert.equal(selectChains(chains, {}).length, 2)
})

test('selectChains explains an unknown module by listing the valid ones, and an unknown id by listing chain ids', () => {
  assert.throws(() => selectChains(chains, { module: 'ratecard' }), /Unknown module "ratecard".*rate-card/)
  assert.throws(() => selectChains(chains, { id: 'nope' }), /Unknown chain "nope".*ratecard-to-pickup-app/)
})

test('a known module with no chains yet says so instead of failing silently', () => {
  assert.throws(() => selectChains(chains, { module: 'ngos' }), /No journeys yet for module "ngos"/)
})

test('formatModuleMap lists every module with its journey ids, or "(no journeys yet)", and the audits on their own line', () => {
  const text = formatModuleMap(chains)
  assert.match(text, /^rate-card: ratecard-to-pickup-app$/m)
  assert.match(text, /^roles: role-to-visible-modules$/m)
  assert.match(text, /^ngos: \(no journeys yet\)$/m)
})

test('formatChainList shows id, title, modules and whether it needs the phone or changes data', () => {
  const text = formatChainList(chains)
  assert.match(text, /ratecard-to-pickup-app.*Rate card items are pickable/)
  assert.match(text, /phone/)
  assert.match(text, /read-only/)
})

test('a module selects only its journeys; the page-crawl audits are never part of a module run', () => {
  const all = [...chains, { id: 'crawl-everything', kind: 'audit', title: 'Crawl', connects: ['roles', 'rate-card'], needs: { personas: ['superAdmin'], mutates: false } }]
  assert.deepEqual(selectChains(all, { module: 'roles' }).map((c) => c.id), ['role-to-visible-modules'])
  assert.deepEqual(selectChains(all, { id: 'crawl-everything' }).map((c) => c.id), ['crawl-everything'])
  assert.match(formatModuleMap(all), /^audit \(whole site.*\): crawl-everything$/m)
  assert.match(formatChainList(all), /crawl-everything: Crawl\n  audit; modules: roles, rate-card/)
})

test('formatModuleMap ends with how many Web Admin modules the shipped journeys cover', () => {
  assert.match(formatModuleMap(chains), /Journeys cover \d+ of \d+ Web Admin modules \(\d+%\)\. Not yet: /)
})

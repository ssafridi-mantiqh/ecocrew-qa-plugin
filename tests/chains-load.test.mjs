import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { loadChains, validateChain, chainsForModule, MODULES, ADMIN_MODULES } from '../src/chains/load.mjs'

const VOCAB = ['read-ratecard', 'read-item-picker']
const good = () => ({
  id: 'ratecard-to-pickup-app',
  kind: 'journey',
  title: 'Rate card items are the items an executive can pick',
  connects: ['rate-card', 'pickup-app'],
  needs: { personas: ['superAdmin'], phone: ['executive'], mutates: false },
  steps: [
    { admin: 'superAdmin', do: 'read-ratecard', save: 'a' },
    { app: 'pickup', do: 'read-item-picker', save: 'b' },
    { expect: 'same-items', left: 'a', right: 'b', explain: 'Rate card item missing from the Pickup App' }
  ]
})

test('a valid chain has no errors', () => {
  assert.deepEqual(validateChain(good(), VOCAB), [])
})

test('an unknown verb is reported with the step number and the verb', () => {
  const c = good(); c.steps[1].do = 'read-itme-picker'
  const errors = validateChain(c, VOCAB)
  assert.ok(errors.some((m) => /step 2/.test(m) && /read-itme-picker/.test(m)))
})

test('an unknown module in connects is reported by name', () => {
  const c = good(); c.connects.push('ratecard')
  assert.ok(validateChain(c, VOCAB).some((m) => /ratecard/.test(m) && /connects/.test(m)))
})

test('a chain that changes data must have a cleanup', () => {
  const c = good(); c.needs.mutates = true
  assert.ok(validateChain(c, VOCAB).some((m) => /cleanup/.test(m)))
  c.cleanup = [{ admin: 'superAdmin', do: 'read-ratecard', how: 'Undo by hand' }]
  assert.deepEqual(validateChain(c, VOCAB), [])
})

test('an expectation without an explain text is reported', () => {
  const c = good(); delete c.steps[2].explain
  assert.ok(validateChain(c, VOCAB).some((m) => /step 3/.test(m) && /explain/.test(m)))
})

test('loadChains reads every .yaml file, validates each and rejects duplicate ids', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chains-'))
  const yaml = `id: a-chain
kind: journey
title: A
connects: [rate-card, pickup-app]
needs: { personas: [superAdmin], mutates: false }
steps:
  - { admin: superAdmin, do: read-ratecard, save: x }
`
  writeFileSync(join(dir, 'a.yaml'), yaml)
  const chains = loadChains(dir, VOCAB)
  assert.equal(chains.length, 1)
  assert.equal(chains[0].id, 'a-chain')
  writeFileSync(join(dir, 'b.yaml'), yaml)
  assert.throws(() => loadChains(dir, VOCAB), /duplicate.*a-chain/i)
})

test('loadChains names the file when a chain is invalid', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chains-'))
  writeFileSync(join(dir, 'bad.yaml'), 'id: bad\ntitle: B\nconnects: [nope]\nneeds: { personas: [superAdmin], mutates: false }\nsteps: []\n')
  assert.throws(() => loadChains(dir, VOCAB), /bad\.yaml/)
})

test('chainsForModule returns exactly the chains naming that module', () => {
  const a = good()
  const b = { ...good(), id: 'other', connects: ['roles'] }
  assert.deepEqual(chainsForModule([a, b], 'rate-card').map((c) => c.id), ['ratecard-to-pickup-app'])
  assert.deepEqual(chainsForModule([a, b], 'roles').map((c) => c.id), ['other'])
})

test('MODULES has the original sixteen plus one per Web Admin sidebar module (docs/GOAL.md)', () => {
  assert.equal(MODULES.length, 32)
  for (const m of ['rate-card', 'pickup-app', 'settlements', 'admin-users', 'users', 'businesses', 'slots', 'feeds', 'b2b-orders', 'ecostore', 'customer-issues', 'configuration', 'cancel-reasons', 'drives', 'festive-offers', 'faqs', 'rzp-ledger', 'drivers', 'b2b-rate-card']) assert.ok(MODULES.includes(m), m)
  // drivers and b2b-rate-card are hidden by web-admin (HIDDEN_MODULE_KEYS), so they do not count until shown
  assert.deepEqual(ADMIN_MODULES, MODULES.filter((m) => !['user-app', 'pickup-app', 'warehouse-app', 'drivers', 'b2b-rate-card'].includes(m)))
})

test('B2B and Eco store chains sit under their own modules, not the B2C "orders" module', () => {
  const all = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
  for (const c of all.filter((c) => (c.tags ?? []).includes('b2b'))) assert.deepEqual(c.connects, ['b2b-orders'], c.id)
  for (const c of all.filter((c) => c.kind === 'journey' && (c.tags ?? []).includes('ecostore'))) assert.ok(c.connects.includes('ecostore') && !c.connects.includes('orders'), c.id)
  assert.ok(all.find((c) => c.id === 'configuration-dialog-requires-fields').connects.includes('configuration'))
})

test('a chain may carry a known reason; it must be a non-empty text', () => {
  const c = good(); c.known = 'dashboard is under development'
  assert.deepEqual(validateChain(c, VOCAB), [])
  c.known = ''
  assert.ok(validateChain(c, VOCAB).some((m) => /known/.test(m)))
})

test('every chain says whether it is a journey or an audit; a journey cannot use a page-crawl verb', () => {
  assert.match(validateChain({ ...good(), kind: undefined }, VOCAB).join(';'), /kind must be journey or audit/)
  assert.match(validateChain({ ...good(), kind: 'smoke' }, VOCAB).join(';'), /kind must be journey or audit/)
  const crawl = { ...good(), steps: [{ admin: 'superAdmin', do: 'check-list-pages', save: 'problems' }] }
  const vocab = [...VOCAB, 'check-list-pages']
  assert.match(validateChain(crawl, vocab).join(';'), /journey cannot use the page-crawl verb check-list-pages: make it kind: audit/)
  assert.deepEqual(validateChain({ ...crawl, kind: 'audit' }, vocab), [])
})

test('the shipped chains: every kind is set, 16 audits crawl pages and no module journey does', () => {
  const dir = fileURLToPath(new URL('../chains/', import.meta.url))
  const chains = loadChains(dir, Object.keys(VOCABULARY))
  assert.ok(chains.every((c) => c.kind === 'journey' || c.kind === 'audit'))
  assert.deepEqual(chains.filter((c) => c.kind === 'audit').map((c) => c.id).sort(), [
    'city-coordinates-reject-blank', 'generic-a11y-basics', 'generic-api-failure-handled', 'generic-dashboard-exports', 'generic-field-validation', 'generic-list-filters', 'generic-navigation',
    'generic-refresh-safe', 'generic-search-probes', 'generic-session-expiry', 'list-pages-basics', 'list-pages-basics-subadmin', 'module-pages-smoke',
    'numeric-fields-known-defects', 'numeric-fields-reject-invalid', 'rbac-every-module-route'
  ])
})

test('a step may only run as a persona the chain lists in needs.personas (only those logins are opened)', () => {
  const c = { ...good(), steps: [{ admin: 'subAdmin', do: good().steps[0].do, save: 'x' }] }
  assert.match(validateChain(c, VOCAB).join(';'), /admin: subAdmin, which needs.personas does not list/)
})

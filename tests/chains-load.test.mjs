import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { loadChains, validateChain, chainsForModule, MODULES } from '../src/chains/load.mjs'

const VOCAB = ['read-ratecard', 'read-item-picker']
const good = () => ({
  id: 'ratecard-to-pickup-app',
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

test('MODULES lists the sixteen module names from the design', () => {
  assert.equal(MODULES.length, 16)
  assert.ok(MODULES.includes('rate-card') && MODULES.includes('pickup-app') && MODULES.includes('settlements'))
})

test('a chain may carry a known reason; it must be a non-empty text', () => {
  const c = good(); c.known = 'dashboard is under development'
  assert.deepEqual(validateChain(c, VOCAB), [])
  c.known = ''
  assert.ok(validateChain(c, VOCAB).some((m) => /known/.test(m)))
})

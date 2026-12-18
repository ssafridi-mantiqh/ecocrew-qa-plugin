import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { fileURLToPath } from 'node:url'

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
const skill = readFileSync(new URL('../skills/ecocrew-qa/SKILL.md', import.meta.url), 'utf8')

test('the README documents every command the tool has', () => {
  for (const cmd of ['ecocrew setup', 'ecocrew check', 'ecocrew check b2c', 'ecocrew order b2c', 'ecocrew test all', 'ecocrew test --id', 'ecocrew list', 'ecocrew list --map', 'ecocrew intake', 'ecocrew report', 'ecocrew feedback', 'ecocrew scrub-runs']) assert.ok(readme.includes(cmd), `README does not mention "${cmd}"`)
})

test('the README documents the safety options and the report features testers will meet', () => {
  for (const word of ['--allow-production-writes', '--url', '--api', '--with-phone', '--with-changes', 'known issue', 'Left behind', 'Needs a stronger model']) assert.ok(readme.includes(word), `README does not mention "${word}"`)
})

test('the tester-facing docs never send anyone to a removed command', () => {
  const docs = ['README.md', 'skills/ecocrew-qa/SKILL.md', 'AGENTS.md', 'rules/AGENTS.md', 'docs/OVERVIEW.md', 'docs/TESTER_HANDOFF.md', 'docs/CHAINS.md', 'docs/FLOWS.md', 'docs/GOAL.md', 'docs/SYSTEM.md']
  const old = /ecocrew(-qa)? (init|doctor|needs|preflight|run|chains)\b|ecocrew-qa\.mjs (init|doctor|needs|preflight|run|chains)\b/
  for (const f of docs) {
    const bad = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').split('\n').filter((l) => old.test(l))
    assert.deepEqual(bad, [], f)
  }
})

test('the README no longer says the tool covers the B2C flow only', () => {
  assert.doesNotMatch(readme, /Status: first slice/)
  assert.doesNotMatch(readme, /It covers the B2C flow only/)
})

test('the chain catalogue lists every shipped chain by id', () => {
  const catalogue = readFileSync(new URL('../docs/CHAINS.md', import.meta.url), 'utf8')
  const ids = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY).map((c) => c.id)
  const missing = ids.filter((id) => !catalogue.includes(id))
  assert.deepEqual(missing, [])
})

test('the skill points the agent at test all and the hand-off line', () => {
  assert.ok(skill.includes('ecocrew test all'))
  assert.ok(skill.includes('Needs a stronger model'))
})

test('the README explains how chains take city and group names from config (no sandbox names are hardcoded)', () => {
  assert.ok(readme.includes('Portability'))
  for (const word of ['{{comparisonCity}}', '{{group}}', 'customer.group', 'city.comparisonName']) assert.ok(readme.includes(word), word)
})

test('the README and skill document the v0.2 features', () => {
  for (const word of ['ECOCREW_QA_HOME', '--profile web', 'ecocrew check', 'ecocrew bug', 'ecocrew discover', 'ecocrew diagnose', 'ecocrew screen', '--env', '--approve', '--file', 'NEEDS HUMAN', '--tag', 'coverage.md']) assert.ok(readme.includes(word), `README does not mention "${word}"`)
  for (const word of ['NEEDS HUMAN', 'ecocrew bug', 'ecocrew check', '--approve', 'never sends anything to Google']) assert.ok(skill.includes(word), `SKILL.md does not mention "${word}"`)
})

test('plugin.json uses only the supported Antigravity fields', () => {
  const m = JSON.parse(readFileSync(new URL('../plugin.json', import.meta.url), 'utf8'))
  const allowed = ['name', 'displayName', 'version', 'description', 'suggestedPrompts', 'logo']
  assert.deepEqual(Object.keys(m).filter((k) => !allowed.includes(k)), [])
  assert.equal(m.name, 'ecocrew-qa')
  assert.ok(m.suggestedPrompts.length >= 2)
})

test('docs/GOAL.md names all 14 Web Admin sidebar areas and AGENTS.md links it', () => {
  const goal = readFileSync(new URL('../docs/GOAL.md', import.meta.url), 'utf8')
  const areas = ['Dashboard', 'Admin users', 'Users', 'Businesses', 'Slots', 'Feeds', 'Impacts', 'Pickup orders', 'B2B pickups', 'Eco store orders', 'Customer issues', 'Warehouse', 'Master directory', 'Settlements']
  for (const a of areas) assert.ok(goal.includes(a), `GOAL.md does not name "${a}"`)
  assert.ok(readFileSync(new URL('../AGENTS.md', import.meta.url), 'utf8').includes('docs/GOAL.md'))
})

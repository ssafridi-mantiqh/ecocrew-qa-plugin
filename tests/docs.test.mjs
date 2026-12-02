import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { fileURLToPath } from 'node:url'

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
const skill = readFileSync(new URL('../skills/ecocrew-qa/SKILL.md', import.meta.url), 'utf8')

test('the README documents every command the tool has', () => {
  for (const cmd of ['init', 'doctor', 'preflight', 'run b2c', 'chains map', 'chains list', 'chains run', 'chains run-all', 'feedback', 'scrub-runs']) assert.ok(readme.includes(cmd), `README does not mention "${cmd}"`)
})

test('the README documents the safety options and the report features testers will meet', () => {
  for (const word of ['--allow-production-writes', '--url', '--api', '--with-phone', '--with-changes', 'known issue', 'Left behind', 'Needs a stronger model']) assert.ok(readme.includes(word), `README does not mention "${word}"`)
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

test('the skill points the agent at run-all and the hand-off line', () => {
  assert.ok(skill.includes('run-all'))
  assert.ok(skill.includes('Needs a stronger model'))
})

test('the Antigravity trial instructions exist, name all three trials, the feedback file and real commands', () => {
  const doc = readFileSync(new URL('../docs/ANTIGRAVITY_TRIAL.md', import.meta.url), 'utf8')
  for (const word of ['Trial 1', 'Trial 2', 'Trial 3', 'agent_feedback.json', 'ecocrew-qa feedback', 'chains run-all', 'chains map', 'doctor', 'Needs a stronger model', 'Do not help']) assert.ok(doc.includes(word), `trial doc does not mention "${word}"`)
})

test('the trial feedback example in the doc matches the schema fields', () => {
  const doc = readFileSync(new URL('../docs/ANTIGRAVITY_TRIAL.md', import.meta.url), 'utf8')
  for (const key of ['stuckPoints', 'unclearInstructions', 'retries', 'missingChecks', 'stepTimings']) assert.ok(doc.includes(key), key)
})

test('the README admits which chains still name Kadapa-specific values', () => {
  assert.ok(readme.includes('Portability'))
  for (const word of ['Sanjeev Nagar', 'Tirupati']) assert.ok(readme.includes(word))
})

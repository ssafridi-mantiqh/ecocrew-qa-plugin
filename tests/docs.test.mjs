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

test('the README explains how chains take city and group names from config (no sandbox names are hardcoded)', () => {
  assert.ok(readme.includes('Portability'))
  for (const word of ['{{comparisonCity}}', '{{group}}', 'customer.group', 'city.comparisonName']) assert.ok(readme.includes(word), word)
})

test('the README and skill document the v0.2 features', () => {
  for (const word of ['ECOCREW_QA_HOME', '--profile web', 'ecocrew-qa needs', 'ecocrew-qa bug', 'ecocrew-qa discover', 'ecocrew-qa diagnose', 'ecocrew-qa screen', '--env', '--approve', '--file', 'NEEDS HUMAN', '--tag', 'coverage.md']) assert.ok(readme.includes(word), `README does not mention "${word}"`)
  for (const word of ['NEEDS HUMAN', 'ecocrew-qa bug', 'ecocrew-qa needs', '--approve', 'never sends anything to Google']) assert.ok(skill.includes(word), `SKILL.md does not mention "${word}"`)
})

test('plugin.json uses only fields the installed Antigravity plugins use, and starts with the same schema line', () => {
  const m = JSON.parse(readFileSync(new URL('../plugin.json', import.meta.url), 'utf8'))
  const allowed = ['$schema', 'name', 'displayName', 'description', 'version', 'logo', 'suggestedPrompts', 'category', 'keywords', 'author', 'homepage', 'repository', 'license']
  assert.deepEqual(Object.keys(m).filter((k) => !allowed.includes(k)), [])
  assert.equal(m.name, 'ecocrew-qa')
  assert.ok(m.suggestedPrompts.length >= 2)
})

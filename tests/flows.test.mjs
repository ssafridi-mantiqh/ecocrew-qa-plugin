import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadChains, MODULES } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { loadFlows, renderFlows } from '../src/flowsdoc.mjs'

const data = loadFlows()
const chains = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
const ids = chains.map((c) => c.id)
const linked = data.flows.flatMap((f) => f.steps.flatMap((s) => s.chains))

test('every chain a flow names exists', () => {
  assert.deepEqual(linked.filter((id) => !ids.includes(id)), [])
})

test('every shipped chain belongs to at least one flow step', () => {
  assert.deepEqual(ids.filter((id) => !linked.includes(id)), [])
})

test('flow and step ids are unique and every step has a rule and modules', () => {
  const flowIds = data.flows.map((f) => f.id)
  assert.equal(new Set(flowIds).size, flowIds.length)
  for (const f of data.flows) {
    const stepIds = f.steps.map((s) => s.id)
    assert.equal(new Set(stepIds).size, stepIds.length, `duplicate step in ${f.id}`)
    for (const s of f.steps) {
      assert.ok(s.rule && s.modules.length, `${f.id}/${s.id} lacks a rule or modules`)
      for (const m of s.modules) assert.ok(MODULES.includes(m) || ['user-app', 'pickup-app', 'warehouse-app'].includes(m), `unknown module ${m}`)
    }
  }
})

test('docs/FLOWS.md is in step with data/flows.json', () => {
  const doc = readFileSync(new URL('../docs/FLOWS.md', import.meta.url), 'utf8')
  assert.equal(doc, renderFlows(data))
})

test('docs/SYSTEM.md names every surface and every flow', () => {
  const doc = readFileSync(new URL('../docs/SYSTEM.md', import.meta.url), 'utf8')
  for (const s of data.surfaces) assert.ok(doc.includes(s.name), `SYSTEM.md misses ${s.name}`)
  for (const f of data.flows) assert.ok(doc.includes(f.id), `SYSTEM.md misses flow ${f.id}`)
})

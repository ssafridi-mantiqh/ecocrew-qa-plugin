import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { loadConfig } from '../src/config.mjs'
import { createRunState, setValue, recordStep, recordDifferences, redact, saveState, loadState } from '../src/state.mjs'

const step = (id) => ({ id, title: id, status: 'pass', label: 'VERIFIED', detail: '', evidence: [], durationMs: 1 })

test('redact removes keys password, token, accessToken, authorization at any depth', () => {
  const out = redact({
    password: 'p1',
    nested: { token: 't1', deeper: [{ accessToken: 'a1', keep: 'ok' }] },
    Authorization: 'Bearer zzz'
  })
  const json = JSON.stringify(out)
  for (const leaked of ['p1', 't1', 'a1', 'Bearer zzz']) assert.ok(!json.includes(leaked), `${leaked} leaked: ${json}`)
  assert.equal(out.nested.deeper[0].keep, 'ok')
})

test('redact replaces token=… in strings', () => {
  const out = redact('https://cs.example/access-check?token=abc.def&x=1')
  assert.ok(out.includes('token=[redacted]'), out)
  assert.ok(!out.includes('abc.def'), out)
  assert.ok(out.includes('x=1'), out)
})

test('saveState writes no value equal to any ECOCREW_* env var', () => {
  const state = createRunState(loadConfig(undefined, {}))
  setValue(state, 'orderId', '812f334c')
  setValue(state, 'oops', 's3cret')
  const dir = mkdtempSync(join(tmpdir(), 'qa-state-'))
  const path = saveState(state, dir, ['s3cret'])
  const text = readFileSync(path, 'utf8')
  assert.ok(!text.includes('s3cret'), text)
  assert.ok(text.includes('812f334c'))
  assert.ok(path.endsWith('run_state.json'))
})

test('recordStep keeps order and runId is unique across two calls', () => {
  const a = createRunState(loadConfig(undefined, {}))
  const b = createRunState(loadConfig(undefined, {}))
  assert.notEqual(a.runId, b.runId)
  recordStep(a, step('doctor'))
  recordStep(a, step('preflight'))
  assert.deepEqual(a.steps.map((s) => s.id), ['doctor', 'preflight'])
})

test('a new run state has no recorded differences, and recordDifferences keeps only non-empty findings', () => {
  const st = createRunState(loadConfig(undefined, {}))
  assert.deepEqual(st.differences, [])
  recordDifferences(st, 'assign', [])
  assert.deepEqual(st.differences, [])
  recordDifferences(st, 'warehouse-unload', ['status: "A" vs "B"'])
  assert.deepEqual(st.differences, [{ step: 'warehouse-unload', messages: ['status: "A" vs "B"'] }])
})

test('loadState restores the run id and the values read so a run can be resumed', () => {
  const st = createRunState(loadConfig(undefined, {}))
  setValue(st, 'orderId', '812f334c')
  setValue(st, 'pickupCode', '5442')
  recordStep(st, step('assign'))
  const dir = mkdtempSync(join(tmpdir(), 'qa-load-'))
  const loaded = loadState(saveState(st, dir))
  assert.equal(loaded.runId, st.runId)
  assert.deepEqual(loaded.values, { orderId: '812f334c', pickupCode: '5442' })
  assert.deepEqual(loaded.steps.map((s) => s.id), ['assign'])
})

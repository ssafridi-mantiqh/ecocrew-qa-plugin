import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { loadConfig } from '../src/config.mjs'
import { createRunState, recordStep } from '../src/state.mjs'
import { finishRun } from '../src/finish.mjs'

const setup = (status = 'pass') => {
  const config = loadConfig(undefined, {})
  config.city.name = 'Kadapa'
  const state = createRunState(config)
  recordStep(state, { id: 's1', title: 'S1', status, label: 'VERIFIED', detail: '', evidence: [], durationMs: 1 })
  const runDir = join(mkdtempSync(join(tmpdir(), 'finish-')), 'runs', 'does-not-exist-yet')
  return { config, state, runDir, rt: { sessions: {} }, secrets: [] }
}

test('finishRun creates the run folder and writes network.json, run_state.json and report.md; exit 0 on a pass', () => {
  const a = setup()
  const code = finishRun({ ...a, log: () => {} })
  assert.equal(code, 0)
  for (const f of ['network.json', 'run_state.json', 'report.md']) assert.ok(existsSync(join(a.runDir, f)), f)
  assert.deepEqual(JSON.parse(readFileSync(join(a.runDir, 'network.json'), 'utf8')), { findings: [], byEndpoint: [] })
})

test('finishRun prints the help for the failed step and exits 1', () => {
  const a = setup('fail')
  const lines = []
  const code = finishRun({ ...a, log: (m) => lines.push(m) })
  assert.equal(code, 1)
  assert.ok(lines.some((l) => /Stopped at "S1"/.test(l)))
})

test('finishRun skips network.json when recording is switched off', () => {
  const a = setup()
  a.config.run.network.enabled = false
  finishRun({ ...a, log: () => {} })
  assert.ok(!existsSync(join(a.runDir, 'network.json')))
})

test('finishRun also writes report.html and prints its path', () => {
  const a = setup()
  const lines = []
  finishRun({ ...a, log: (m) => lines.push(m) })
  assert.ok(existsSync(join(a.runDir, 'report.html')))
  assert.ok(lines.some((l) => l.includes(`HTML report: ${join(a.runDir, 'report.html')}`)))
})

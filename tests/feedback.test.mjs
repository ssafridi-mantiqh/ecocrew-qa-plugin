import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { loadConfig } from '../src/config.mjs'
import { createRunState, recordStep } from '../src/state.mjs'
import { validateFeedback, bundleFeedback } from '../src/feedback.mjs'
import { renderReport } from '../src/report.mjs'

const good = () => ({ stuckPoints: [], unclearInstructions: ['README does not say where .env goes'], retries: [], missingChecks: [], stepTimings: [{ step: 'doctor', seconds: 4 }] })

test('validateFeedback accepts the full shape and names each missing field', () => {
  assert.deepEqual(validateFeedback(good()), [])
  const bad = good(); delete bad.retries
  assert.deepEqual(validateFeedback(bad), ['missing retries (a list)'])
  assert.ok(validateFeedback({}).length === 5)
})

test('validateFeedback rejects a field that is not a list', () => {
  const bad = good(); bad.stuckPoints = 'nothing'
  assert.deepEqual(validateFeedback(bad), ['stuckPoints must be a list'])
})

function makeRun({ fail = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'bundle-'))
  const runDir = join(dir, 'runs', 'run-1-abc123')
  mkdirSync(join(runDir, 'maestro', 'f', '.maestro', 'tests', 't', 'screenshots'), { recursive: true })
  writeFileSync(join(runDir, 'report.md'), 'password hunter2secret in report')
  writeFileSync(join(runDir, 'run_state.json'), '{}')
  writeFileSync(join(runDir, 'network.json'), '{}')
  writeFileSync(join(runDir, 'agent_feedback.json'), JSON.stringify(good()))
  writeFileSync(join(runDir, 'maestro', 'f', 'maestro.log'), 'raw device log hunter2secret')
  writeFileSync(join(runDir, 'maestro', 'f', '.maestro', 'tests', 't', 'screenshots', 'a.png'), 'png')
  return { runDir, out: join(dir, 'out'), fail }
}

test('bundleFeedback copies report, state, network and feedback with secrets removed, and leaves raw device logs out', () => {
  const { runDir, out } = makeRun()
  const res = bundleFeedback({ runDir, outDir: out, secrets: ['hunter2secret'], failed: false })
  assert.deepEqual(readdirSync(out).sort(), ['agent_feedback.json', 'network.json', 'report.md', 'run_state.json'])
  assert.ok(!readFileSync(join(out, 'report.md'), 'utf8').includes('hunter2secret'))
  assert.equal(res.files.length, 4)
})

test('bundleFeedback adds screenshots only when the run failed', () => {
  const { runDir, out } = makeRun()
  bundleFeedback({ runDir, outDir: out, secrets: [], failed: true })
  assert.ok(existsSync(join(out, 'screenshots')))
  assert.equal(readdirSync(join(out, 'screenshots')).length, 1)
})

test('bundleFeedback refuses a feedback file that is invalid', () => {
  const { runDir, out } = makeRun()
  writeFileSync(join(runDir, 'agent_feedback.json'), '{}')
  assert.throws(() => bundleFeedback({ runDir, outDir: out, secrets: [], failed: false }), /agent_feedback\.json is not valid/)
})

const state = (status) => {
  const c = loadConfig(undefined, {}); c.city.name = 'Kadapa'
  const st = createRunState(c)
  recordStep(st, { id: 's', title: 'S', status, label: 'VERIFIED', detail: '', evidence: [], durationMs: 1 })
  return st
}

test('the report ends with whether a stronger model is needed, and why', () => {
  const clean = renderReport(state('pass')).trim().split('\n').at(-1)
  assert.match(clean, /^Needs a stronger model: no/)
  const failed = renderReport(state('fail')).trim().split('\n').at(-1)
  assert.match(failed, /^Needs a stronger model: yes, because a step failed/)
})

test('a backend error finding or a difference between admin views also asks for a stronger model', () => {
  const a = state('pass'); a.network = { findings: [{ severity: 'error', kind: 'server-error', endpoint: '/x', persona: 'p', step: 's', detail: 'd' }], byEndpoint: [] }
  assert.match(renderReport(a).trim().split('\n').at(-1), /yes, because .*backend error/)
  const b = state('pass'); b.differences = [{ step: 's', messages: ['x'] }]
  assert.match(renderReport(b).trim().split('\n').at(-1), /yes, because .*differ/)
})

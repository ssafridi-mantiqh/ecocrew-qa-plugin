import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { loadConfig } from '../src/config.mjs'
import { createRunState, recordStep, recordDifferences, setValue } from '../src/state.mjs'
import { renderReport, writeReport, runOutcome } from '../src/report.mjs'

const step = (id, status = 'pass', label = 'VERIFIED', detail = '', evidence = []) => ({ id, title: `Title of ${id}`, status, label, detail, evidence, durationMs: 5 })
const baseState = () => {
  const c = loadConfig(undefined, {})
  c.city.name = 'Kadapa'
  c.personas.superAdmin.email = 'superadmin@example.com'
  c.personas.subAdmin = { email: 'subadmin@example.com', role: 'Rayachoti-admin' }
  return createRunState(c)
}

test('renderReport lists every step in order with its label', () => {
  const st = baseState()
  recordStep(st, step('doctor', 'pass', 'VERIFIED'))
  recordStep(st, step('place-order', 'pass', 'OBSERVED'))
  recordStep(st, step('assign', 'pass', 'HYPOTHESIS'))
  const md = renderReport(st)
  const i = ['doctor', 'place-order', 'assign'].map((id) => md.indexOf(`Title of ${id}`))
  assert.ok(i.every((x) => x > 0) && i[0] < i[1] && i[1] < i[2], JSON.stringify(i))
  assert.match(md, /\| 1 \| Title of doctor \| pass \| VERIFIED \|/)
  assert.match(md, /\| 2 \| Title of place-order \| pass \| OBSERVED \|/)
  assert.match(md, /\| 3 \| Title of assign \| pass \| HYPOTHESIS \|/)
})

test("renderReport shows 'None' when no differences were recorded, and lists them when there are some", () => {
  const st = baseState()
  recordStep(st, step('assign'))
  assert.match(renderReport(st), /## Differences between admin views\s+None/)
  recordDifferences(st, 'warehouse-unload', ['status: "A" vs "B"'])
  const md = renderReport(st)
  assert.ok(!/Differences between admin views\s+None/.test(md))
  assert.match(md, /warehouse-unload/)
  assert.match(md, /status: "A" vs "B"/)
})

test("renderReport contains no 'token=' query value and none of the env secrets", () => {
  const st = baseState()
  recordStep(st, step('x', 'pass', 'OBSERVED', 'link https://cs.example/access-check?token=abc.def and the password s3cret-pw was typed'))
  const md = renderReport(st, { secrets: ['s3cret-pw'] })
  assert.ok(!md.includes('abc.def'), md)
  assert.ok(!md.includes('s3cret-pw'), md)
  assert.ok(md.includes('token=[redacted]'))
})

test('renderReport marks a failed run clearly in the first line', () => {
  const st = baseState()
  recordStep(st, step('doctor'))
  recordStep(st, step('warehouse-unload', 'fail', 'OBSERVED', 'Invalid security code'))
  recordStep(st, step('customer-closeout', 'skip'))
  assert.match(renderReport(st).split('\n')[0], /FAILED at warehouse-unload/)
})

test('renderReport marks a clean run as PASSED', () => {
  const st = baseState()
  recordStep(st, step('doctor'))
  assert.match(renderReport(st).split('\n')[0], /PASSED/)
})

test('renderReport shows the values read and only OBSERVED or HYPOTHESIS steps under Observations', () => {
  const st = baseState()
  setValue(st, 'orderId', '812f334c-e29e-40c4-aaa0-8ba458da9305')
  setValue(st, 'pickupCode', '5442')
  setValue(st, 'unloadOtp', '2961')
  recordStep(st, step('a', 'pass', 'VERIFIED', 'fine'))
  recordStep(st, step('b', 'pass', 'OBSERVED', 'photo missing in admin'))
  recordStep(st, step('c', 'pass', 'HYPOTHESIS', 'maybe slow'))
  const md = renderReport(st)
  for (const v of ['812f334c-e29e-40c4-aaa0-8ba458da9305', '5442', '2961']) assert.ok(md.includes(v), v)
  const obs = md.slice(md.indexOf('## Observations'))
  assert.match(obs, /photo missing in admin/)
  assert.match(obs, /maybe slow/)
  assert.ok(!/fine/.test(obs))
})

test('renderReport escapes table-breaking characters in details', () => {
  const st = baseState()
  recordStep(st, step('a', 'pass', 'VERIFIED', 'a | b\nc'))
  const row = renderReport(st).split('\n').find((l) => l.includes('Title of a'))
  assert.ok(row.includes('a \\| b c'), row)
})

test('writeReport writes report.md in the given directory', () => {
  const st = baseState()
  recordStep(st, step('doctor'))
  const dir = mkdtempSync(join(tmpdir(), 'qa-rep-'))
  const path = writeReport(st, dir)
  assert.ok(path.endsWith('report.md'))
  assert.match(readFileSync(path, 'utf8'), /Title of doctor/)
})

test('renderReport says whether the edge cases were on', () => {
  const on = baseState()
  on.config.run.edgeCases = true
  recordStep(on, step('doctor'))
  assert.match(renderReport(on), /- Edge cases: on/)
  const off = baseState()
  recordStep(off, step('doctor'))
  assert.match(renderReport(off), /- Edge cases: off/)
})

test('a run the tester declined is not reported as PASSED and does not exit 0', () => {
  const st = baseState()
  recordStep(st, step('doctor'))
  recordStep(st, step('place-order', 'skip', 'OBSERVED', 'Not confirmed by the tester'))
  assert.match(renderReport(st).split('\n')[0], /NOT COMPLETED/)
  assert.equal(runOutcome(st).exitCode, 1)
})

test('a resumed run says how many earlier steps it did not re-run', () => {
  const st = baseState()
  recordStep(st, step('doctor', 'skip', 'OBSERVED', 'Skipped (resumed from customer-closeout)'))
  recordStep(st, step('customer-closeout'))
  assert.match(renderReport(st).split('\n')[0], /PASSED \(resumed: 1 earlier step not re-run\)/)
  assert.equal(runOutcome(st).exitCode, 0)
})

test('the report states which material and weight this run collected', () => {
  const st = baseState()
  recordStep(st, step('doctor'))
  setValue(st, 'material', 'Cardboard')
  setValue(st, 'weightKg', 7)
  const text = renderReport(st)
  assert.match(text, /- Material: Cardboard/)
  assert.match(text, /- Weight kg: 7/)
})

test('a failed run lists what a person should do next, with the resume command', () => {
  const st = baseState()
  recordStep(st, step('assign', 'fail', 'OBSERVED', 'Timed out'))
  const text = renderReport(st)
  assert.match(text, /## What to do next/)
  assert.match(text, new RegExp(`--resume ${st.runId}`))
})

test('a passed run has no "What to do next" section', () => {
  const st = baseState()
  recordStep(st, step('doctor'))
  assert.doesNotMatch(renderReport(st), /What to do next/)
})

test('the report summarises backend findings from the network log', () => {
  const st = baseState()
  recordStep(st, step('assign'))
  st.network = {
    findings: [{ severity: 'error', kind: 'server-error', endpoint: '/orders/:id', persona: 'superAdmin', step: 'assign', detail: 'GET 500 in 90 ms' }],
    byEndpoint: [{ endpoint: '/orders/:id', calls: 3, p50Ms: 90, maxMs: 120, errors: 1 }]
  }
  const text = renderReport(st)
  assert.match(text, /## Backend and network findings/)
  assert.match(text, /1 error/)
  assert.match(text, /server-error.*\/orders\/:id.*assign/)
  assert.match(text, /Slowest endpoints/)
})

test('the report says no backend problems were seen when the log is clean, and says nothing when recording was off', () => {
  const clean = baseState()
  recordStep(clean, step('doctor'))
  clean.network = { findings: [], byEndpoint: [] }
  assert.match(renderReport(clean), /No backend problems seen/)
  const off = baseState()
  recordStep(off, step('doctor'))
  assert.doesNotMatch(renderReport(off), /Backend and network findings/)
})

test('known issues do not fail the run: the title counts them and the exit code stays 0', () => {
  const st = baseState()
  recordStep(st, step('doctor'))
  recordStep(st, { ...step('chain:3', 'known', 'OBSERVED', 'totals identical (known: under development)') })
  assert.match(renderReport(st).split('\n')[0], /PASSED with 1 known issue/)
  assert.equal(runOutcome(st).exitCode, 0)
  assert.match(renderReport(st), /## Known issues/)
  assert.match(renderReport(st), /under development/)
})

test('the Left behind section does not claim a cleanup failed (some records simply cannot be removed)', () => {
  const st = baseState()
  recordStep(st, step('doctor'))
  st.leftovers = [{ chain: 'new-executive-to-login', step: 'new-executive-to-login:leaves', how: 'A blocked executive stays' }]
  const text = renderReport(st)
  assert.doesNotMatch(text, /cleanup step did not finish/)
  assert.match(text, /remain/)
})

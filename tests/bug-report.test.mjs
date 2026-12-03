import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BUG_COLUMNS, buildBugRows, toCsv, parseCsv, suggestPriority } from '../src/bug-report.mjs'

const state = (over = {}) => ({
  runId: 'run-1', config: { env: { adminUrl: 'https://x.sandbox.in' } },
  chainMeta: [{ id: 'dash', connects: ['dashboard', 'cities'], tags: [] }],
  steps: [
    { id: 'dash:3', title: 'Dashboard totals differ: expect differs', status: 'fail', detail: 'Dashboard B2C totals are identical for the two compared cities, so the dashboard is not scoped by city', evidence: ['screens/a.png'] },
    { id: 'dash:1', title: 'read totals', status: 'pass', detail: 'ok', evidence: [] },
    { id: 'iso:1', title: 'Franchise probe', status: 'known', detail: 'The sub-admin can read another city (known: scoping not in place)', evidence: [] }
  ],
  network: { findings: [{ severity: 'error', kind: '5xx', endpoint: 'GET /order', detail: 'status 500 x3' }, { severity: 'warn', kind: 'slow', endpoint: 'GET /city', detail: '4s' }] },
  ...over
})

test('the header is exactly the team bug sheet header', () => {
  const header = readFileSync(new URL('../docs/bugs-2026-12-02.csv', import.meta.url), 'utf8').split('\n')[0]
  assert.equal(BUG_COLUMNS.join(','), header)
})

test('failed steps and error-level network findings become rows; passes, warnings and known issues do not (unless asked)', () => {
  const rows = buildBugRows({ state: state() })
  assert.equal(rows.length, 2)
  assert.match(rows[0].Title, /Dashboard totals differ/)
  assert.equal(rows[0]['Module / App'], 'Web Admin (dashboard; cities)')
  assert.equal(rows[0].Status, 'New')
  assert.match(rows[0]['Evidence (chain / where)'], /dash.*run-1.*screens\/a\.png/s)
  assert.match(rows[0]['Steps to reproduce'], /chains run --id dash/)
  assert.match(rows[1].Title, /GET \/order/)
  assert.equal(buildBugRows({ state: state(), includeKnown: true }).length, 3)
})

test('priority is a suggestion by rule and the notes say so', () => {
  assert.equal(suggestPriority('The sub-admin can read another city through these endpoints'), 'P1')
  assert.equal(suggestPriority('status 500 x3'), 'P1')
  assert.equal(suggestPriority('totals are identical'), 'P2')
  const rows = buildBugRows({ state: state() })
  assert.match(rows[0].Notes, /Priority is a suggestion/)
})

test('ids continue after the highest id in an existing sheet export and possible duplicates are marked, not dropped', () => {
  const existing = toCsv([{ ID: 'B22', Priority: 'P2', Title: 'Dashboard totals differ: expect differs', 'Module / App': '', Status: 'New', 'Steps to reproduce': '', Expected: '', Actual: '', 'Evidence (chain / where)': '', Notes: '' }])
  const rows = buildBugRows({ state: state(), existing: parseCsv(existing) })
  assert.equal(rows[0].ID, 'B23')
  assert.equal(rows[1].ID, 'B24')
  assert.match(rows[0].Notes, /possible duplicate of B22/)
  assert.doesNotMatch(rows[1].Notes, /duplicate/)
})

test('csv quoting survives commas, quotes and newlines and parses back', () => {
  const row = Object.fromEntries(BUG_COLUMNS.map((c) => [c, '']))
  row.Title = 'a, "b"\nc'
  assert.equal(parseCsv(toCsv([row]))[0].Title, 'a, "b"\nc')
})

test('no secret reaches the csv', () => {
  const rows = buildBugRows({ state: state({ steps: [{ id: 'dash:3', title: 'x', status: 'fail', detail: 'login with hunter2secret failed token=abc123', evidence: [] }], network: null }), secrets: ['hunter2secret'] })
  const csv = toCsv(rows)
  assert.doesNotMatch(csv, /hunter2secret|abc123/)
})

test('errors the tool injected on purpose (API-failure chain) are never reported as backend bugs', () => {
  const rows = buildBugRows({ state: state({ steps: [], network: { findings: [
    { severity: 'error', kind: 'server-error', endpoint: 'GET /time-slot', detail: '10 times: GET 500 in 165 ms: {"status":"ERROR","message":"simulated by ecocrew-qa"}' },
    { severity: 'error', kind: 'server-error', endpoint: 'GET /order', detail: '2 times: GET 500 in 90 ms: {"message":"db down"}' }
  ] } }), secrets: [] })
  assert.deepEqual(rows.map((r) => r.Title), ['Backend error on GET /order'])
})

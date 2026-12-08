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

test('the header is the team bug sheet header', () => {
  assert.equal(toCsv([]).split('\n')[0], 'ID,Priority,Title,Module / App,Status,Steps to reproduce,Expected,Actual,Evidence (chain / where),Notes')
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

test('offerBugs saves bugs.csv only after a yes, and nothing when there are no failures', async () => {
  const { mkdtempSync, existsSync: ex, readFileSync: rf } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join: j } = await import('node:path')
  const { offerBugs } = await import('../src/bug-report.mjs')
  const state = { runId: 'run-x', config: { env: { adminUrl: 'https://a' } }, steps: [{ id: 'c:s', title: 'Step', status: 'fail', detail: 'boom' }] }
  const no = mkdtempSync(j(tmpdir(), 'bug-'))
  assert.equal(await offerBugs({ state, runDir: no, confirm: async () => false, log: () => {} }), 0)
  assert.equal(ex(j(no, 'bugs.csv')), false)
  const yes = mkdtempSync(j(tmpdir(), 'bug-'))
  assert.equal(await offerBugs({ state, runDir: yes, confirm: async () => true, log: () => {} }), 1)
  assert.match(rf(j(yes, 'bugs.csv'), 'utf8'), /Step/)
  let asked = false
  assert.equal(await offerBugs({ state: { ...state, steps: [] }, runDir: yes, confirm: async () => { asked = true; return true }, log: () => {} }), 0)
  assert.equal(asked, false)
})

test('addManualBug appends rows with the next id, a duplicate note and no secrets', async () => {
  const { mkdtempSync, readFileSync: rf } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join: j } = await import('node:path')
  const { addManualBug, parseCsv: pc } = await import('../src/bug-report.mjs')
  const file = j(mkdtempSync(j(tmpdir(), 'bug-')), 'm.csv')
  const answers = ['Back is stuck', 'User App', 'place order, press back', 'goes back', 'nothing, secret1234 shown', '', '']
  const ask = async (q, def) => answers.shift() || def
  const a = await addManualBug({ ask, file, secrets: ['secret1234'] })
  assert.equal(a.ID, 'B01')
  assert.equal(a.Priority, 'P2')
  assert.doesNotMatch(a.Actual, /secret1234/)
  const again = ['Back is stuck', '', 's', 'e', 'a', 'p1', 'n']
  const b = await addManualBug({ ask: async (q, def) => again.shift() || def, file })
  assert.equal(b.ID, 'B02')
  assert.equal(b.Priority, 'P1')
  assert.match(b.Notes, /duplicate of B01/)
  assert.equal(pc(rf(file, 'utf8')).length, 2)
})

test('bug add: input that ends early exits 1 with a message, not a stack trace', async () => {
  const { spawnSync } = await import('node:child_process')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const home = mkdtempSync(`${tmpdir()}/bugadd-`)
  const r = spawnSync('node', ['bin/ecocrew-qa.mjs', 'bug', 'add'], { input: 'x\n', encoding: 'utf8', env: { ...process.env, ECOCREW_QA_HOME: home } })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /nothing saved/)
  assert.doesNotMatch(r.stderr, /\n\s+at /)
})

test('bugs.csv: no ": expect ..." tail in Title or Expected; identical findings fold into a count and the first three ids', async () => {
  const { summarizeActual } = await import('../src/bug-report.mjs')
  const ids = ['461452aa', 'e4f4e6d9', '1a2b3c4d', '9f8e7d6c']
  const found = ids.map((id) => `Business ${id} is on Active businesses with status "pending" (the tab asks for approved)`).concat('Business 5e5e5e5e is deleted but listed on Active businesses').join(', ')
  const s = state({ steps: [{ id: 'biz:2', title: 'Business tabs hold only their status: expect empty', status: 'fail', detail: `Tabs hold their status. found: ${found}`, evidence: [] }], network: null })
  const [row] = buildBugRows({ state: s })
  assert.equal(row.Title, 'Business tabs hold only their status')
  assert.equal(row.Expected, 'Business tabs hold only their status passes.')
  assert.equal(row.Actual, 'Tabs hold their status. Found:\n- 4x Business <id> is on Active businesses with status "pending" (the tab asks for approved) (first: 461452aa, e4f4e6d9, 1a2b3c4d)\n- Business 5e5e5e5e is deleted but listed on Active businesses')
  assert.equal(summarizeActual('Totals are identical'), 'Totals are identical')
})

test('offerBugs without a terminal (save: yes) writes bugs.csv and never asks; save: no only says how to save later', async () => {
  const { offerBugs } = await import('../src/bug-report.mjs')
  const { mkdtempSync, existsSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(`${tmpdir()}/offer-`)
  const confirm = async () => { throw new Error('must not ask') }
  const logs = []
  assert.equal(await offerBugs({ state: state(), runDir: dir, confirm, save: 'no', log: (l) => logs.push(l) }), 0)
  assert.equal(existsSync(`${dir}/bugs.csv`), false)
  assert.match(logs.at(-1), /ecocrew bug --from run-1/)
  assert.equal(await offerBugs({ state: state(), runDir: dir, confirm, save: 'yes', log: () => {} }), 2)
  assert.equal(existsSync(`${dir}/bugs.csv`), true)
})

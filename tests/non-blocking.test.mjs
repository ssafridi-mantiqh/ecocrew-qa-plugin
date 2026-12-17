import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfig } from '../src/config.mjs'
import { createRunState } from '../src/state.mjs'
import { executeSteps } from '../src/orchestrator.mjs'
import { writeProgress, setupFailed } from '../src/finish.mjs'
import { reportTitle } from '../src/report.mjs'

const freshState = () => { const c = loadConfig(undefined, {}); c.city.name = 'Kadapa'; return createRunState(c) }

test('the report headline says IN PROGRESS while running, FAILED at setup when it could not start, the outcome when finished', () => {
  const s = freshState()
  assert.equal(reportTitle(s), 'PASSED')
  s.progress = '3 steps done'
  assert.match(reportTitle(s), /^IN PROGRESS \(3 steps done/)
  delete s.progress
  s.setupError = 'TimeoutError: sign-in'
  assert.equal(reportTitle(s), 'FAILED at setup: TimeoutError: sign-in')
})

test('writeProgress leaves a readable report and state file, and never throws', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'prog-')), 'run-x')
  const s = freshState()
  const path = writeProgress({ state: s, runDir: dir })
  assert.match(readFileSync(path, 'utf8'), /IN PROGRESS/)
  assert.ok(existsSync(join(dir, 'run_state.json')))
  assert.equal(writeProgress({ state: s, runDir: '/proc/definitely/not/writable' }), null)
})

test('setupFailed writes a FAILED at setup report, prints where it is, and returns exit code 1', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'setup-')), 'run-y')
  const out = []
  const code = setupFailed({ state: freshState(), runDir: dir, error: new Error('page.goto: Timeout 30000ms\nstack line'), log: (m) => out.push(m) })
  assert.equal(code, 1)
  assert.match(readFileSync(join(dir, 'report.md'), 'utf8'), /FAILED at setup: page\.goto: Timeout 30000ms/)
  assert.match(out.join('\n'), /Report: .*report\.md/)
})

test('executeSteps checkpoints after every step, so a crash mid-run still leaves a report', async () => {
  const s = freshState()
  let n = 0
  const ctx = { config: s.config, state: s, sessions: {}, secrets: [], confirm: async () => true, checkpoint: () => n++ }
  const step = (id) => ({ id, title: id, run: async () => ({ label: 'VERIFIED', detail: 'ok' }) })
  await executeSteps([step('a'), step('b'), step('c')], ctx)
  assert.equal(n, 3)
})

const cli = (...args) => spawnSync('node', ['bin/ecocrew.mjs', ...args], { encoding: 'utf8', input: '', timeout: 15000, env: { ...process.env, ECOCREW_QA_HOME: mkdtempSync(join(tmpdir(), 'home-')) } })

test('--help, help <cmd> and list print and exit 0 without waiting for input', () => {
  for (const args of [['setup', '--help'], ['test', '-h'], ['help', 'bug'], ['help', 'check'], ['list']]) {
    const r = cli(...args)
    assert.equal(r.status, 0, `${args.join(' ')} -> ${r.status} ${r.stderr}`)
    assert.ok(r.stdout.length > 20)
  }
  assert.match(cli('setup', '--help').stdout, /^setup: /)
  assert.match(cli('list').stdout, /ecocrew order <name>[\s\S]*ecocrew test <name>/)
})

test('bare test without a terminal prints the list and exits 2 instead of waiting', () => {
  const r = cli('test')
  assert.equal(r.status, 2)
  assert.match(r.stdout, /ecocrew test <name>/)
  assert.doesNotMatch(r.stdout, /^\s*\d+\. /m, 'no numbered menu')
})

test('commands that run say which state folder they use', () => {
  assert.match(cli('check').stdout, /^State: /m)
})

test('the old command names are gone: each says the one to use and exits 2', () => {
  for (const [args, use] of [[['init'], /ecocrew setup/], [['doctor'], /ecocrew check/], [['needs', '--id', 'x'], /ecocrew check <module>/], [['preflight'], /ecocrew check b2c/], [['run', 'b2c'], /ecocrew order b2c/], [['chains', 'list'], /ecocrew list <module>/]]) {
    const r = cli(...args)
    assert.equal(r.status, 2, args.join(' '))
    assert.match(r.stderr, /is no longer a command/)
    assert.match(r.stderr, use)
  }
})

test('the wrong verb for a flow is refused with the right one', () => {
  const t = cli('test', 'b2c')
  assert.equal(t.status, 2)
  assert.match(t.stderr, /ecocrew order b2c/)
  const o = cli('order', 'groups')
  assert.equal(o.status, 2)
  assert.match(o.stderr, /ecocrew test <module>/)
  assert.match(cli('help', 'order').stdout, /^order: /)
  assert.match(cli('report').stderr, /No run yet/)
})

test('the chain summary table shows each chain as a journey or an audit', async () => {
  const { renderReport } = await import('../src/report.mjs')
  const s = freshState()
  s.chainsRun = ['role-to-visible-modules', 'generic-navigation']
  s.chainMeta = [{ id: 'role-to-visible-modules', kind: 'journey' }, { id: 'generic-navigation', kind: 'audit' }]
  s.steps = [{ id: 'role-to-visible-modules:1', title: 't', status: 'pass' }, { id: 'generic-navigation:1', title: 't', status: 'pass' }]
  const text = renderReport(s)
  assert.match(text, /\| Chain \| Kind \| Result \| Steps \|/)
  assert.match(text, /\| role-to-visible-modules \| journey \| pass/)
  assert.match(text, /\| generic-navigation \| audit \| pass/)
})

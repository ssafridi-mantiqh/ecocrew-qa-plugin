import { test } from 'node:test'
import assert from 'node:assert/strict'
import { selectForRunAll, summarizeChainResults } from '../src/chains/runall.mjs'
import { loadConfig } from '../src/config.mjs'
import { createRunState, recordStep } from '../src/state.mjs'
import { renderReport } from '../src/report.mjs'
import { parseChainsArgs } from '../src/chains/cli.mjs'

const c = (id, { mutates = false, phone = [] } = {}) => ({ id, title: id, connects: ['orders'], needs: { personas: ['superAdmin'], mutates, ...(phone.length ? { phone } : {}) } })
const chains = [c('a-read'), c('b-phone', { phone: ['customer'] }), c('c-change', { mutates: true }), c('d-change-phone', { mutates: true, phone: ['user'] })]

test('run-all picks only read-only chains without a phone by default', () => {
  assert.deepEqual(selectForRunAll(chains, {}).map((x) => x.id), ['a-read'])
})

test('--with-phone adds read-only chains that need the phone; --with-changes adds data-changing ones', () => {
  assert.deepEqual(selectForRunAll(chains, { withPhone: true }).map((x) => x.id), ['a-read', 'b-phone'])
  assert.deepEqual(selectForRunAll(chains, { withChanges: true }).map((x) => x.id), ['a-read', 'c-change'])
  assert.deepEqual(selectForRunAll(chains, { withPhone: true, withChanges: true }).map((x) => x.id), ['a-read', 'b-phone', 'c-change', 'd-change-phone'])
})

test('summarizeChainResults gives one row per chain: fail beats known beats pass, and counts steps', () => {
  const steps = [
    { id: 'a-read:1', status: 'pass' }, { id: 'a-read:2', status: 'pass' },
    { id: 'b:1', status: 'pass' }, { id: 'b:2', status: 'known' },
    { id: 'c:1', status: 'pass' }, { id: 'c:2', status: 'fail' }, { id: 'c:3', status: 'skip' }, { id: 'c:cleanup-1', status: 'pass' }
  ]
  assert.deepEqual(summarizeChainResults(steps, ['a-read', 'b', 'c', 'never-ran']), [
    { chain: 'a-read', result: 'pass', steps: 2 },
    { chain: 'b', result: 'known', steps: 2 },
    { chain: 'c', result: 'fail', steps: 4 },
    { chain: 'never-ran', result: 'not run', steps: 0 }
  ])
})

test('the report shows a Chain summary table when the run recorded which chains it ran', () => {
  const config = loadConfig(undefined, {}); config.city.name = 'Kadapa'
  const st = createRunState(config)
  recordStep(st, { id: 'a-read:1', title: 'A', status: 'pass', label: 'VERIFIED', detail: '', evidence: [], durationMs: 1 })
  st.chainsRun = ['a-read']
  const text = renderReport(st)
  assert.match(text, /## Chain summary/)
  assert.match(text, /\| a-read \|  \| pass \| 1 \|/)
})

test('parseChainsArgs knows run-all and its flags', () => {
  assert.deepEqual(parseChainsArgs(['chains', 'run-all', '--with-phone', '--with-changes', '--yes']),
    { action: 'run-all', module: null, tag: null, id: null, yes: true, resume: null, withPhone: true, withChanges: true })
})

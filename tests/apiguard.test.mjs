import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveApiBase, waitForApiBase } from '../src/apiguard.mjs'

const sess = (base) => ({ superAdmin: { detectedApiBase: () => base } })
const cfg = (apiBase) => ({ env: { adminUrl: 'https://x.sandbox.in', apiBase } })

test('a configured base is used as is, source configured', () => {
  const r = resolveApiBase({ config: cfg('https://a/sandbox'), sessions: sess(null), changesData: true })
  assert.deepEqual([r.apiBase, r.source, r.warning], ['https://a/sandbox', 'configured', null])
})

test('an empty base is filled from what the admin called, flagged as detected', () => {
  const r = resolveApiBase({ config: cfg(''), sessions: sess('https://a/sandbox'), changesData: false })
  assert.deepEqual([r.apiBase, r.source], ['https://a/sandbox', 'detected'])
})

test('a detected PRODUCTION api refuses data changes, but read-only runs continue', () => {
  assert.throws(() => resolveApiBase({ config: cfg(''), sessions: sess('https://api.ecocrew.in'), changesData: true }), /API.*production/i)
  assert.equal(resolveApiBase({ config: cfg(''), sessions: sess('https://api.ecocrew.in'), changesData: false }).apiBase, 'https://api.ecocrew.in')
})

test('when nothing could be detected, a data-changing run refuses (fail safe) and a read-only one notes it', () => {
  assert.throws(() => resolveApiBase({ config: cfg(''), sessions: sess(null), changesData: true }), /--api/)
  assert.match(resolveApiBase({ config: cfg(''), sessions: sess(null), changesData: false }).warning, /could not detect/i)
})

test('a configured base that differs from the detected one is a warning, and the production check uses the detected one', () => {
  const r = resolveApiBase({ config: cfg('https://a/sandbox'), sessions: sess('https://a'), changesData: false })
  assert.match(r.warning, /mismatch/i)
  assert.throws(() => resolveApiBase({ config: cfg('https://a/sandbox'), sessions: sess('https://api.ecocrew.in'), changesData: true }), /production/i)
})

test('waitForApiBase waits until the detection stops changing, not for the first answer', async () => {
  const answers = [null, 'https://api.x', 'https://api.x/sandbox', 'https://api.x/sandbox', 'https://api.x/sandbox', 'https://api.x/sandbox', 'https://api.x/sandbox']
  let i = 0
  const slept = []
  const got = await waitForApiBase(() => answers[Math.min(i++, answers.length - 1)], async (ms) => slept.push(ms), { settleMs: 1000, stepMs: 500 })
  assert.equal(got, 'https://api.x/sandbox')
  assert.ok(slept.length <= 6)
  let calls = 0
  assert.equal(await waitForApiBase(() => null, async () => calls++, { maxMs: 2000, stepMs: 500 }), null)
  assert.equal(calls, 4, 'gives up after maxMs when nothing is detected')
})

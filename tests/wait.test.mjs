import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pollUntil, withReauth } from '../src/wait.mjs'

test('pollUntil resolves on the third poll', async () => {
  let n = 0
  const v = await pollUntil(async () => (++n < 3 ? null : 'row'), { timeoutMs: 1000, intervalMs: 5, what: 'a row' })
  assert.equal(v, 'row')
  assert.equal(n, 3)
})

test("pollUntil rejects with the 'what' text after timeoutMs", async () => {
  await assert.rejects(
    pollUntil(async () => null, { timeoutMs: 30, intervalMs: 5, what: 'the Completed list' }),
    /Timed out after 30 ms waiting for the Completed list/
  )
})

test('pollUntil does not give up while the value is still slow', async () => {
  let clock = 0
  const o = { intervalMs: 500, what: 'slow list', now: () => clock, sleep: async (ms) => { clock += ms } }
  const fn = async () => (clock >= 7500 ? 'ready' : null)
  assert.equal(await pollUntil(fn, { ...o, timeoutMs: 30000 }), 'ready')
  clock = 0
  await assert.rejects(pollUntil(fn, { ...o, timeoutMs: 5000 }), /Timed out after 5000 ms waiting for slow list/)
})

test('pollUntil treats 0 and empty string as ready values (only null, undefined, false mean "not yet")', async () => {
  assert.equal(await pollUntil(async () => 0, { timeoutMs: 50, intervalMs: 5, what: 'x' }), 0)
  assert.equal(await pollUntil(async () => '', { timeoutMs: 50, intervalMs: 5, what: 'x' }), '')
})

const authError = () => Object.assign(new Error('signed out'), { code: 'AUTH' })

test('withReauth retries exactly once after an AUTH error', async () => {
  let logins = 0
  let calls = 0
  const session = { ensureLoggedIn: async () => { logins++ } }
  const out = await withReauth(session, async () => { if (++calls === 1) throw authError(); return 'ok' })
  assert.equal(out, 'ok')
  assert.equal(logins, 1)
  assert.equal(calls, 2)
})

test('withReauth gives up after a second AUTH error and logs in only once', async () => {
  let logins = 0
  const session = { ensureLoggedIn: async () => { logins++ } }
  await assert.rejects(withReauth(session, async () => { throw authError() }), /signed out/)
  assert.equal(logins, 1)
})

test('withReauth does not swallow non-AUTH errors', async () => {
  let logins = 0
  const session = { ensureLoggedIn: async () => { logins++ } }
  await assert.rejects(withReauth(session, async () => { throw new Error('boom') }), /boom/)
  assert.equal(logins, 0)
})

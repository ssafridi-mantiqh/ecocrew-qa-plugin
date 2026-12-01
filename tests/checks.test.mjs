import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compareViews, idsFromHref, readListStatus } from '../src/admin/checks.mjs'
import { STATUS } from '../src/parsers.mjs'

const rows = JSON.parse(readFileSync(new URL('./fixtures/list-rows.json', import.meta.url), 'utf8')).rows

test('compareViews returns [] for equal objects', () => {
  assert.deepEqual(compareViews({ status: 'x', n: { a: 1 } }, { status: 'x', n: { a: 1 } }), [])
})

test('compareViews gives one message per differing key naming the key and both values', () => {
  const out = compareViews({ status: 'Order placed', stock: 1248, same: 1 }, { status: 'Order assigned', stock: 1208, same: 1 })
  assert.equal(out.length, 2)
  assert.ok(out.some((m) => m.includes('status') && m.includes('Order placed') && m.includes('Order assigned')), JSON.stringify(out))
  assert.ok(out.some((m) => m.includes('stock') && m.includes('1248') && m.includes('1208')), JSON.stringify(out))
})

test('compareViews reports a key that exists on only one side', () => {
  const out = compareViews({ a: 1 }, { a: 1, b: 2 })
  assert.equal(out.length, 1)
  assert.match(out[0], /b/)
})

test('idsFromHref parses the two ids from an OCC link', () => {
  assert.deepEqual(
    idsFromHref('/pickup-schedule/occ-info-details/812f334c-e29e-40c4-aaa0-8ba458da9305/d3a1df03-dc09-4383-8802-1f285de4b670'),
    { orderId: '812f334c-e29e-40c4-aaa0-8ba458da9305', slotId: 'd3a1df03-dc09-4383-8802-1f285de4b670' }
  )
  assert.equal(idsFromHref('/dashboard'), null)
})

/** A session whose page returns no rows for the first three reads and the real row on the fourth. */
function fakeSession(rowsByRead) {
  let reads = 0
  const slept = []
  const visited = []
  const page = {
    evaluate: async (_fn, arg) => (arg !== undefined ? true : rowsByRead(++reads)),
    waitForTimeout: async (ms) => { slept.push(ms) }
  }
  return { s: { page, goto: async (p) => { visited.push(p) }, ensureLoggedIn: async () => {} }, slept, visited, reads: () => reads }
}

test('readListStatus polls rather than sleeps: rows appear on the 4th evaluation', async () => {
  const { s, slept, visited } = fakeSession((n) => (n < 4 ? [] : [rows[0]]))
  const status = await readListStatus(s, { kind: 'Ongoing', mobile: '8190845416', slot: 'Evening' }, { intervalMs: 1, timeoutMs: 2000 })
  assert.equal(status, STATUS.ASSIGNED)
  assert.deepEqual(slept, [], 'no fixed waits')
  assert.deepEqual(visited, ['/pickup-schedule/list-pickup-schedule/Ongoing'])
})

test('readListStatus returns null at once for a list that loaded empty', async () => {
  const { s, reads } = fakeSession(() => ['No pickup orders found'])
  const status = await readListStatus(s, { kind: 'Ongoing', mobile: '8190845416', slot: 'Evening' }, { intervalMs: 1, timeoutMs: 2000 })
  assert.equal(status, null)
  assert.equal(reads(), 1)
})

test('readListStatus ignores rows for other customers', async () => {
  const other = '1 Rayachoti Trader 9848022338 2026-12-02 Tomorrow - - Rayachoti 516269 - - - Order placed View'
  const { s } = fakeSession((n) => (n < 2 ? [other] : [other, rows[3]]))
  const status = await readListStatus(s, { kind: 'Completed', mobile: '8190845416', slot: null }, { intervalMs: 1, timeoutMs: 2000 })
  assert.equal(status, STATUS.UNLOADED)
})

test('readListStatus signs in again once when the session was lost', async () => {
  let gotos = 0
  let logins = 0
  const page = { evaluate: async (_f, arg) => (arg !== undefined ? true : [rows[1]]), waitForTimeout: async () => {} }
  const s = {
    page,
    ensureLoggedIn: async () => { logins++ },
    goto: async () => { if (++gotos === 1) throw Object.assign(new Error('signed out'), { code: 'AUTH' }) }
  }
  const status = await readListStatus(s, { kind: 'Ongoing', mobile: '8190845416', slot: 'Evening' }, { intervalMs: 1, timeoutMs: 2000 })
  assert.equal(status, STATUS.ARRIVED)
  assert.equal(logins, 1)
})

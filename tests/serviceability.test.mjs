import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgeServedPincodes, checkServedPincodes } from '../src/admin/serviceability.mjs'

const ok = [{ pincode: '560049', color: '#b3d6b3', place_id: 'a' }, { pincode: '560066', color: '#b3d6b3', place_id: 'b' }]

test('a clean served list with the customer\'s pincode has no problems', () => {
  assert.deepEqual(judgeServedPincodes(ok, { pincode: '560049' }), [])
  assert.deepEqual(judgeServedPincodes(ok, {}), [])
})

test('judgeServedPincodes reports malformed, duplicate and unmapped entries', () => {
  const bad = [...ok, { pincode: '56006', color: '#fff', place_id: 'c' }, { pincode: '560049', color: '#fff', place_id: 'd' }, { pincode: '560100', color: '#fff' }]
  const problems = judgeServedPincodes(bad, {})
  assert.ok(problems.some((p) => /56006.*6 digits/.test(p)))
  assert.ok(problems.some((p) => /560049.*more than once/.test(p)))
  assert.ok(problems.some((p) => /560100.*place/.test(p)))
})

test('judgeServedPincodes says when the customer\'s pincode is not served, and when the list is empty or not a list', () => {
  assert.ok(judgeServedPincodes(ok, { pincode: '560001' }).some((p) => /560001.*not.*served/i.test(p)))
  assert.ok(judgeServedPincodes([], {}).some((p) => /no served pincodes/i.test(p)))
  assert.ok(judgeServedPincodes(null, {}).some((p) => /no served pincodes/i.test(p)))
})

test('checkServedPincodes reads the map API as the admin and returns the problems', async () => {
  const session = { goto: async () => {}, waitForResponse: async (_p, action) => { await action(); return { json: async () => ok } } }
  assert.deepEqual(await checkServedPincodes(session, { pincode: '560049' }), [])
  assert.ok((await checkServedPincodes(session, { pincode: '560001' })).some((p) => /560001/.test(p)))
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupFromOrders } from '../src/admin/groups.mjs'
import { resolveArgs } from '../src/chains/args.mjs'

const order = (mobile, group, created) => ({ userId: { mobile }, areaGroup: group ? { name: group } : null, created })

test('groupFromOrders takes the group of the customer\'s most recent order', () => {
  const body = { order: [order('111', 'Begur 1', '2026-11-01'), order('9000000011', 'Whitefield 1', '2026-10-01'), order('9000000011', 'Whitefield 2', '2026-12-02')] }
  assert.equal(groupFromOrders([body], '9000000011'), 'Whitefield 2')
})

test('groupFromOrders looks across several pages and ignores orders with no group', () => {
  const a = { order: [order('9000000011', null, '2026-12-05')] }
  const b = { order: [order('9000000011', 'Begur 3', '2026-12-01')] }
  assert.equal(groupFromOrders([a, b], '9000000011'), 'Begur 3')
})

test('groupFromOrders says nothing when the customer has no order or the bodies are unusable', () => {
  assert.equal(groupFromOrders([{ order: [order('111', 'Begur 1')] }], '9000000011'), null)
  assert.equal(groupFromOrders([null, {}, { order: 'x' }], '9000000011'), null)
  assert.equal(groupFromOrders([{ order: [order('9000000011', 'Begur 1')] }], ''), null)
})

const ctx = (over = {}) => ({ config: { customer: { mobile: '9000000011' } }, sessions: {}, ...over })

test('{{group}} falls back to the group found from the customer\'s orders and says so', async () => {
  const c = ctx({ customerGroup: async () => 'Whitefield 1' })
  assert.equal((await resolveArgs({ g: '{{group}}' }, c)).g, 'Whitefield 1')
  assert.equal(c.autoPicked.group, 'Whitefield 1')
})

test('{{group}} still asks a person when the orders do not show it', async () => {
  await assert.rejects(() => resolveArgs({ g: '{{group}}' }, ctx({ customerGroup: async () => null })), (e) => e.code === 'NEEDS_HUMAN' && /customer\.group/.test(e.gate.resume))
})

test('a configured customer.group wins over discovery', async () => {
  const c = ctx({ customerGroup: async () => { throw new Error('should not be called') } })
  c.config.customer.group = 'North Zone'
  assert.equal((await resolveArgs({ g: '{{group}}' }, c)).g, 'North Zone')
})

import { readCustomerGroup } from '../src/admin/groups.mjs'

function fakeSession(byStatus) {
  const calls = []
  const first = { url: () => 'https://api.test/order?page=1&limit=100&status=Ongoing&warehouseIds=a,b', request: () => ({ allHeaders: async () => ({ authorization: 'Bearer x' }) }), json: async () => ({ order: [] }) }
  return {
    calls,
    goto: async () => {},
    waitForResponse: async (_part, action) => { await action(); return first },
    context: { request: { get: async (url, { headers }) => {
      const u = new URL(url)
      calls.push({ status: u.searchParams.get('status'), search: u.searchParams.get('search'), page: u.searchParams.get('page'), auth: headers.authorization })
      return { ok: () => true, json: async () => ({ order: byStatus[u.searchParams.get('status')] ?? [] }) }
    } } }
  }
}

test('readCustomerGroup searches the customer by mobile in each list with the page\'s own sign-in and stops at the first hit', async () => {
  const s = fakeSession({ Completed: [order('9000000011', 'Begur 2', '2026-11-01')] })
  assert.equal(await readCustomerGroup(s, '9000000011'), 'Begur 2')
  assert.deepEqual(s.calls.map((c) => c.status), ['Ongoing', 'Completed'])
  assert.ok(s.calls.every((c) => c.search === '9000000011' && c.auth === 'Bearer x' && c.page === '1'))
})

test('readCustomerGroup is null when the customer has no order in any list', async () => {
  assert.equal(await readCustomerGroup(fakeSession({}), '9000000011'), null)
  assert.equal(await readCustomerGroup(fakeSession({}), ''), null)
})

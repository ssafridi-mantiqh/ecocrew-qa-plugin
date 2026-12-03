import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openOrdersOf, cancelOrder, cancelCustomerOrders, CANCEL_REASON } from '../src/admin/ordercancel.mjs'

const order = (id, mobile, status, label) => ({ id, status, userId: { mobile }, timeslot_id: { label } })

test('openOrdersOf lists the customer\'s open orders with the slot word the details page needs', () => {
  const bodies = [{ order: [order('a', '819', 'placed', 'Morning Slot'), order('b', '819', 'cancelled', 'Morning Slot'), order('c', '999', 'placed', 'Morning Slot'), order('d', '819', 'executive assigned', 'Evening Slot')] }]
  assert.deepEqual(openOrdersOf(bodies, '819'), [{ id: 'a', slot: 'Morning' }, { id: 'd', slot: 'Evening' }])
})

test('openOrdersOf skips finished orders and unusable bodies, and lists each order once', () => {
  const o = order('a', '819', 'placed', 'Morning Slot')
  assert.deepEqual(openOrdersOf([null, {}, { order: [o, order('x', '819', 'completed', 'Morning Slot'), order('y', '819', 'Cancelled', 'Morning Slot')] }, { order: [o] }], '819'), [{ id: 'a', slot: 'Morning' }])
  assert.deepEqual(openOrdersOf([{ order: [o] }], ''), [])
})

function fakePage(log, { dialog = true } = {}) {
  const chain = (name) => ({
    click: async () => log.push(`click ${name}`),
    fill: async (v) => log.push(`fill ${name}=${v}`),
    getByText: (t) => chain(t),
    getByRole: (r, o) => chain(`${r}:${o.name}`),
    locator: (sel) => chain(sel),
    first: () => chain(name),
    waitFor: async () => { if (!dialog) throw new Error('no dialog'); log.push(`wait ${name}`) }
  })
  return { ...chain('page'), waitForTimeout: async () => {}, waitForURL: async () => log.push('url') }
}

test('cancelOrder opens the details page, picks the reason, writes a QA note and confirms', async () => {
  const log = []
  const session = { goto: async (p) => log.push(`goto ${p}`), page: fakePage(log) }
  await cancelOrder(session, { id: 'abc', slot: 'Morning' })
  assert.equal(log[0], 'goto /pickup-schedule/occ-info-details/abc/Morning')
  assert.ok(log.includes(`click ${CANCEL_REASON}`))
  assert.ok(log.some((l) => /^fill .*=QA/.test(l)))
  assert.equal(log.at(-1).startsWith('click') || log.at(-1) === 'url', true)
  assert.ok(log.some((l) => l === 'click button:Cancel pickup'))
})

test('cancelOrder says so when the cancel dialog never opens', async () => {
  const session = { goto: async () => {}, page: fakePage([], { dialog: false }) }
  await assert.rejects(() => cancelOrder(session, { id: 'abc', slot: 'Morning' }), /cancel dialog/i)
})

test('cancelCustomerOrders cancels every open order and reports how many', async () => {
  const cancelled = []
  const r = await cancelCustomerOrders({}, '819', { find: async () => [{ id: 'a', slot: 'Morning' }, { id: 'b', slot: 'Evening' }], cancel: async (_s, o) => cancelled.push(o.id) })
  assert.deepEqual(cancelled, ['a', 'b'])
  assert.equal(r.cancelled, 2)
})

test('cancelCustomerOrders with nothing open does nothing', async () => {
  const r = await cancelCustomerOrders({}, '819', { find: async () => [], cancel: async () => { throw new Error('no') } })
  assert.equal(r.cancelled, 0)
})

test('cancelCustomerOrders with keep leaves the orders open and says which', async () => {
  const r = await cancelCustomerOrders({}, '819', { keep: true, find: async () => [{ id: 'a', slot: 'Morning' }], cancel: async () => { throw new Error('must not cancel') } })
  assert.deepEqual(r, { cancelled: 0, ids: [], kept: ['a'] })
})

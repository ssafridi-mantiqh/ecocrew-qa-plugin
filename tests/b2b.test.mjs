import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgeB2bLists, judgeListRow, judgeDetail, judgeSearch, judgeRendered } from '../src/admin/b2b.mjs'

const order = (id, status, slot = 'm', extra = {}) => ({
  id, status, timeSlotId: slot, pickupDate: '2026-12-06',
  userBusinessDetails: { name: 'Clothing', userDetails: { name: 'Hemavati', mobile: '9988558855' }, addressDetails: { fullAddress: '103, Whitefield Main Road' } },
  executiveDetails: { name: 'Amby' }, timeSlotDetails: { label: 'Morning Slot' }, ...extra
})
const clean = () => ({
  Ongoing: { orders: [order('a', 'closed'), order('b', 'placed', 'e')], paginationCount: 2, totalOrder: [{ id: 'm', label: 'Morning Slot', totalorder: '1' }, { id: 'e', label: 'Evening Slot', totalorder: '1' }] },
  Completed: { orders: [order('c', 'un_loaded')], paginationCount: 1, totalOrder: [{ id: 'm', label: 'Morning Slot', totalorder: '1' }] },
  Cancelled: { orders: [order('d', 'cancelled')], paginationCount: 1, totalOrder: [] }
})

test('consistent B2B lists have no problems', () => assert.deepEqual(judgeB2bLists(clean()), []))

test('an order in two lists, a duplicate and a wrong status are reported', () => {
  const l = clean()
  l.Completed.orders.push(order('a', 'un_loaded'))
  l.Completed.paginationCount = 2
  l.Ongoing.orders.push(order('b', 'placed', 'e'))
  l.Cancelled.orders.push(order('e', 'placed'))
  const p = judgeB2bLists(l)
  assert.ok(p.some((x) => /a is in both Ongoing and Completed/.test(x)))
  assert.ok(p.some((x) => /Ongoing: order b is listed more than once/.test(x)))
  assert.ok(p.some((x) => /Cancelled list has order e with status "placed"/.test(x)))
})

test('a count or slot badge that differs from the rows is reported', () => {
  const l = clean()
  l.Ongoing.paginationCount = 5
  l.Completed.totalOrder = [{ id: 'm', label: 'Morning Slot', totalorder: '4' }]
  const p = judgeB2bLists(l)
  assert.ok(p.some((x) => /API says 5 orders but returned 2/.test(x)))
  assert.ok(p.some((x) => /Morning Slot badge says 4 but 1 rows/.test(x)))
})

test('Ongoing must not hold an order that is already completed or cancelled', () => {
  const l = clean()
  l.Ongoing.orders.push(order('z', 'un_loaded')); l.Ongoing.paginationCount = 3
  assert.ok(judgeB2bLists(l).some((x) => /already un_loaded/.test(x)))
})

test('a list row shows the order data and the status text', () => {
  const cells = ['1', 'Clothing', 'Hemavati', '9988558855', '06-12-2026', 'Amby 8369614661', 'Donated', 'Order closed by pickup executive', 'View']
  assert.deepEqual(judgeListRow(cells, order('a', 'closed')), [])
  const bad = judgeListRow(['1', 'Other', 'Hemavati', '1111111111', 'Order placed'], order('a', 'closed'))
  assert.ok(bad.some((x) => /business "Clothing"/.test(x)) && bad.some((x) => /mobile 9988558855/.test(x)) && bad.some((x) => /should read "Order closed/.test(x)))
})

test('a details page must show the order id in its address and the same customer, date, slot and executive', () => {
  const values = ['Hemavati', '9988558855', 'Clothing', '103, Whitefield Main Road, Bengaluru', '2026-12-06', 'Morning Slot 10:00:00 14:00:00', 'Amby']
  assert.deepEqual(judgeDetail(order('a', 'closed'), { url: '/x/a/m', values }), [])
  const p = judgeDetail(order('a', 'closed'), { url: '/x/other/m', values: values.filter((v) => v !== 'Amby' && v !== '2026-12-06') })
  assert.ok(p.some((x) => /order id a/.test(x)) && p.some((x) => /pickup executive "Amby"/.test(x)) && p.some((x) => /pickup date/.test(x)))
})

test('a mobile search must return only that mobile and every order that has it', () => {
  const a = order('a', 'closed')
  const other = order('o', 'closed', 'm', { userBusinessDetails: { name: 'X', userDetails: { name: 'Y', mobile: '1234567890' } } })
  assert.deepEqual(judgeSearch('9988558855', [a], ['a']), [])
  const p = judgeSearch('9988558855', [a, other], ['a', 'b'])
  assert.ok(p.some((x) => /order o of mobile 1234567890/.test(x)) && p.some((x) => /did not return order b/.test(x)))
})

test('judgeRendered compares the rows shown with the rows returned', () => {
  assert.deepEqual(judgeRendered('Ongoing', 3, 3), [])
  assert.match(judgeRendered('Ongoing', 0, 3)[0], /shows 0 rows but its API call returned 3/)
})

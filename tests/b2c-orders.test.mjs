import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toListOrder, judgeSlotCount, judgeB2cTable, judgeOccDetail } from '../src/admin/b2c-orders.mjs'

const o = (over) => ({ id: 'o1', status: 'placed', timeslot_id: { id: 'm', label: 'Morning Slot' }, userId: { name: 'Asha', mobile: '9000000001' }, ...over })

test('toListOrder gives the shape judgeB2bLists reads', () => {
  assert.deepEqual(toListOrder(o()), { id: 'o1', status: 'placed', timeSlotId: 'm' })
})

test('judgeSlotCount: one slot of one list: the count the API reports equals the rows it returned', () => {
  assert.deepEqual(judgeSlotCount('Ongoing', { label: 'Morning Slot', totalorder: '2' }, 2, 2), [])
  assert.deepEqual(judgeSlotCount('Ongoing', { label: 'Morning Slot', totalorder: '3' }, 2, 1), [
    'Ongoing Morning Slot: the API says 2 orders but returned 1'
  ])
})

test('judgeB2cTable: the table shows the API page (username, mobile), blank names as -', () => {
  const api = [o(), o({ id: 'o2', userId: { name: '', mobile: '9000000002' } })]
  assert.deepEqual(judgeB2cTable('Ongoing', api, [['1', 'Asha', '9000000001', '₹0'], ['2', '-', '9000000002', '₹0']]), [])
  assert.deepEqual(judgeB2cTable('Ongoing', api, [['1', 'Ravi', '9000000001', '₹0']]), [
    'Ongoing shows 1 rows but its API page has 2',
    'Ongoing order o1: the table shows user "Ravi" but the API has "Asha"',
    'Ongoing order o2 (mobile ending 0002) is in the API page but not in the table'
  ])
})

test('judgeOccDetail: the OCC page carries the order and slot in its address and shows the customer and slot', () => {
  assert.deepEqual(judgeOccDetail(o(), { url: '/pickup-schedule/occ-info-details/o1/m', text: 'Asha 9000000001 Morning Slot' }), [])
  assert.deepEqual(judgeOccDetail(o(), { url: '/pickup-schedule/occ-info-details/o9/m', text: 'nothing' }), [
    'OCC page address /pickup-schedule/occ-info-details/o9/m does not carry order o1',
    'OCC page for order o1 does not show the customer mobile ending 0001',
    'OCC page for order o1 does not show the slot "Morning Slot"'
  ])
})

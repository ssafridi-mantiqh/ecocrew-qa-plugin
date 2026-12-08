import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseUserKpis, judgeUserKpis, judgeUserRows, judgeUserDetail, pickupValue } from '../src/admin/users.mjs'

const kpiText = '1,42,302 | No. of active users | 83,825 | No. of pickups requests | 13,852 | No. of pickups requests cancelled | 54 | No. of ecostore orders | 263 | No. of ecostore orders cancelled | Users | Referrals'
const kpi = { activeUser: 142302, pickupOrders: 83825, pickupOrdersCanceled: 13852, ecoStoreOrder: 54, ecoStoreOrderCanceled: 263 }

test('parseUserKpis reads the five cards (Indian digit grouping), telling "requests" from "requests cancelled"', () => {
  assert.deepEqual(parseUserKpis(kpiText), kpi)
})

test('judgeUserKpis: cards equal /user/kpi, and active users cannot exceed all users', () => {
  assert.deepEqual(judgeUserKpis(kpi, parseUserKpis(kpiText), 145360), [])
  assert.deepEqual(judgeUserKpis({ ...kpi, pickupOrders: 1 }, parseUserKpis(kpiText), 100), [
    'Users card "No. of pickups requests" shows 83825 but /user/kpi says 1',
    'Users: 142302 active users is more than the 100 users in the list'
  ])
})

const u = (over) => ({ id: 'aaaaaaaa-1', name: 'Test', mobile: '9000000001', email: null, isBlocked: false, ...over })

test('judgeUserRows: the table shows the API page; blank name and email show as --; Blocked follows isBlocked', () => {
  const api = [u(), u({ id: 'bbbbbbbb-2', name: '', mobile: '9000000002', email: 'a@example.com', isBlocked: true })]
  const ui = [['1', 'Test', '9000000001', '--', 'Active', 'View Details Block'], ['2', '--', '9000000002', 'a@example.com', 'Blocked', 'View Details Unblock']]
  assert.deepEqual(judgeUserRows(api, ui), [])
  const bad = [['1', 'Other', '9000000001', '--', 'Blocked', 'View Details Block']]
  assert.deepEqual(judgeUserRows(api, bad), [
    'The Users table shows 1 rows but the API page has 2',
    'User aaaaaaaa: the table shows name "Other" but the API has "Test"',
    'User aaaaaaaa: the table shows Blocked but the API says active',
    'User bbbbbbbb is in the API page but not in the table'
  ])
})

test('judgeUserDetail: profile = list row = /user/:id, and the Pickups table = /user/pickUp/:id', () => {
  const pickups = { total: 1, result: [{ order_amount_received: 150, order_executive_amount: 120 }] }
  assert.deepEqual(judgeUserDetail(u(), [u()], { name: 'Test', mobile: '9000000001', pickupRows: [['1', '-', '---', '₹120.00', 'done', '-', '-', 'View Details']] }, pickups), [])
  assert.deepEqual(judgeUserDetail(u(), [u({ mobile: '9000000009' })], { name: 'Tst', mobile: '9000000001', pickupRows: [] }, pickups), [
    'User aaaaaaaa: /user/:id has mobile ending 0009 but the list has 0001',
    'User aaaaaaaa: the profile shows name "Tst" but the list has "Test"',
    'User aaaaaaaa: the Pickups table shows 0 rows but /user/pickUp says 1'
  ])
  assert.deepEqual(judgeUserDetail(u(), [u()], { name: 'Test', mobile: '9000000001', pickupRows: [['1', '-', '---', '₹99.00', 'done', '-', '-', 'View Details']] }, pickups), [
    'User aaaaaaaa: pickup row 1 shows value 99 but the API\'s figures give 120'
  ])
})

test('pickupValue follows web-admin pickupFinalAmount: executive amount less charge and tip, plus cashback, less payout, under 5 is 0', () => {
  assert.equal(pickupValue({ order_amount_received: 100, order_executive_amount: null }), 0)
  assert.equal(pickupValue({ order_executive_amount: 200, pickup_charge: 20, tip_amount: 10, order_cashback: 5, order_earlier_ecocash: 0, payout_charge_percentage: 2 }), 171)
  assert.equal(pickupValue({ order_executive_amount: 4 }), 0)
})

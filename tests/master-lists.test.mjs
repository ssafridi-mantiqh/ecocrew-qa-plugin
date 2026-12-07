import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgeDrives, judgeDriveTable, istDateTime, judgeOffers, judgeOfferTable } from '../src/admin/master-lists.mjs'

const d = (over) => ({ id: 'd1', name: 'Bgm2', startDate: '2026-12-11', endDate: '2026-12-12', deleted: false, area: { name: 'Bgm2-group', deleted: false }, ...over })

test('judgeDrives: the live Belagavi drives pass; bad dates, a missing or deleted group, a deleted drive fail', () => {
  assert.deepEqual(judgeDrives('Belagavi', [d(), d({ id: 'd2', name: 'Bgm-drive-1', startDate: '2026-12-04', endDate: '2026-12-07' })]), [])
  assert.deepEqual(judgeDrives('Belagavi', [d({ startDate: '2026-12-13' }), d({ id: 'd2', name: ' ', area: null, deleted: true }), d({ id: 'd3', name: 'X', area: { name: 'G', deleted: true } })]), [
    'Drive "Bgm2" (Belagavi) ends 2026-12-12 before it starts 2026-12-13',
    'Drive d2 (Belagavi) has no name',
    'Drive d2 (Belagavi) has no group',
    'Drive d2 (Belagavi) is deleted but listed',
    'Drive "X" (Belagavi) belongs to group "G", which is deleted'
  ])
})

test('judgeDriveTable: the Drives table shows the API page (name, group)', () => {
  assert.deepEqual(judgeDriveTable([d()], [['Bgm2', 'Bgm2-group', '11-12-2026', '12-12-2026', 'Active', '']]), [])
  assert.deepEqual(judgeDriveTable([d()], [['Bgm2', 'Other', '', '', '', '']]), ['Drive "Bgm2": the table shows group "Other" but the API has "Bgm2-group"'])
})

test('istDateTime prints an API time the way the Festive offers table does (IST)', () => {
  assert.equal(istDateTime('2023-11-05T00:00:00.954Z'), '05-11-2023, 05:30 AM')
  assert.equal(istDateTime('2023-11-21T05:30:00.000Z'), '21-11-2023, 11:00 AM')
  assert.equal(istDateTime('2026-11-14T18:29:59.999Z'), '14-11-2026, 11:59 PM')
})

const o = (over) => ({ of_id: 'o1', of_title: 'Diwali', of_from: '2026-12-01T00:00:00Z', of_to: '2026-12-20T00:00:00Z', of_order_value: 500, of_offer_cashback: 100, of_active: true, of_status: 'running', of_priority: 1, ...over })
const now = new Date('2026-12-07T00:00:00Z')

test('judgeOffers: status follows the dates for every offer; value rules and overlaps only for active offers', () => {
  assert.deepEqual(judgeOffers([o(), o({ of_id: 'o2', of_title: 'test', of_to: '2026-11-14T18:29:59Z', of_from: '2026-11-13T18:30:00Z', of_status: 'expired', of_active: false, of_offer_cashback: 700, of_order_value: 600 })], now), [])
  assert.deepEqual(judgeOffers([o({ of_title: 'test', of_to: '2026-11-14T18:29:59Z', of_from: '2026-11-13T18:30:00Z', of_active: false })], now), ['Offer "test" ended 2026-11-14 but its status is still "running"'])
  assert.deepEqual(judgeOffers([o({ of_offer_cashback: 600 }), o({ of_id: 'o2', of_title: 'Other', of_from: '2026-12-10T00:00:00Z' })], now), [
    'Active offer "Diwali" gives ₹600 cashback on a ₹500 order (more than the order)',
    'Active offers "Diwali" and "Other" overlap in dates with the same priority 1'
  ])
})

test('judgeOfferTable: the Festive offers table shows the API page', () => {
  const api = [o({ of_from: '2023-11-05T00:00:00.954Z', of_to: '2023-11-21T05:30:00.000Z', of_active: false })]
  assert.deepEqual(judgeOfferTable(api, [['1', 'Diwali', '05-11-2023, 05:30 AM', '21-11-2023, 11:00 AM', '₹500', '₹100', 'OFF', 'View']]), [])
  assert.deepEqual(judgeOfferTable(api, [['1', 'Diwali', '05-11-2023, 05:30 AM', '21-11-2023, 11:00 AM', '₹50', '₹100', 'ON', 'View']]), [
    'Offer "Diwali": the table shows order value "₹50" but the API has "₹500"',
    'Offer "Diwali": the table shows ON but the API says inactive'
  ])
})

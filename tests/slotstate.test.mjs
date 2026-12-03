import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { parseSlotState } from '../src/chains/slotstate.mjs'
import { makeSlotLimitData } from '../src/admin/slotlimits.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'

const node = (attrs, children = []) => ({ attributes: attrs, children })
const screen = (slotAttrs) => node({}, [
  node({ text: 'When should our pickup executive arrive?' }),
  node({ text: '10:00 AM to 02:00 PM (Morning Slot)', enabled: 'true', clickable: 'true' }),
  node({ text: '03:00 PM to 07:00 PM (Evening Slot)', ...slotAttrs })
])

test('parseSlotState returns the state attributes of the slot whose text contains the label', () => {
  const s = parseSlotState(screen({ enabled: 'false', clickable: 'false', selected: 'false', bounds: '[1,2][3,4]' }), 'Evening Slot')
  assert.deepEqual(s, { text: '03:00 PM to 07:00 PM (Evening Slot)', enabled: 'false', clickable: 'false', selected: 'false' })
})

test('parseSlotState leaves out position data so scrolling does not look like a change', () => {
  const a = parseSlotState(screen({ enabled: 'true', bounds: '[1,2][3,4]' }), 'Evening Slot')
  const b = parseSlotState(screen({ enabled: 'true', bounds: '[9,9][9,9]' }), 'Evening Slot')
  assert.deepEqual(a, b)
})

test('parseSlotState fails clearly when the schedule screen or the slot is not showing', () => {
  assert.throws(() => parseSlotState(node({ text: 'Home' }), 'Evening Slot'), /schedule screen/i)
  assert.throws(() => parseSlotState(node({}, [node({ text: 'When should our pickup executive arrive?' })]), 'Evening Slot'), /No slot containing "Evening Slot"/)
})

test('makeSlotLimitData can pick the day offset and the limit (default ten days ahead, limit 5)', () => {
  const d = makeSlotLimitData('run-1-abc123', { group: 'G', today: new Date('2026-12-02T10:00:00Z'), daysAhead: 2, limit: 0 })
  assert.equal(d.date, '2026-12-04')
  assert.equal(d.limit, 0)
  assert.equal(makeSlotLimitData('run-1-abc123', { group: 'G', today: new Date('2026-12-02T10:00:00Z') }).limit, 5)
})

test('the User App slot chain ships: it needs the phone, changes data and deletes the override in its cleanup', () => {
  const c = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY).find((x) => x.id === 'group-slot-limit-reaches-user-app')
  assert.equal(c.needs.mutates, true)
  assert.deepEqual(c.needs.phone, ['customer'])
  assert.equal(c.cleanup[0].do, 'delete-slot-limit')
})

import { parseSlotPick } from '../src/chains/slotstate.mjs'

const withButton = (enabled, extra = []) => node({}, [
  node({ text: 'When should our pickup executive arrive?' }),
  node({ text: 'Select Payout Option', enabled }),
  ...extra
])

test('parseSlotPick reports whether Select Payout Option is enabled and any notice about the slot', () => {
  assert.deepEqual(parseSlotPick(withButton('true')), { payoutEnabled: 'true', notices: [] })
  const blocked = parseSlotPick(withButton('false', [node({ text: 'This slot is fully booked' }), node({ text: 'Knock the door' })]))
  assert.deepEqual(blocked, { payoutEnabled: 'false', notices: ['This slot is fully booked'] })
})

test('parseSlotPick fails clearly when the schedule screen is not showing', () => {
  assert.throws(() => parseSlotPick(node({ text: 'Home' })), /schedule screen/i)
})

import { parseConfirmOutcome } from '../src/chains/slotstate.mjs'

test('parseConfirmOutcome says placed when PICKUP REQUEST PLACED is on screen', () => {
  assert.deepEqual(parseConfirmOutcome(node({}, [node({ text: 'PICKUP REQUEST PLACED' })])), { placed: true, notices: [] })
})

test('parseConfirmOutcome says not placed and keeps any notice (error, full slot) when the request was refused', () => {
  const out = parseConfirmOutcome(node({}, [node({ text: 'Confirm Pickup' }), node({ text: 'Selected slot is not available' }), node({ text: 'Home - 34, Ummar Masjid' })]))
  assert.equal(out.placed, false)
  assert.deepEqual(out.notices, ['Selected slot is not available'])
})

test('the confirm-order chain ships: phone, changes data, deletes the override in its cleanup', () => {
  const c = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY).find((x) => x.id === 'group-slot-limit-blocks-order')
  assert.equal(c.needs.mutates, true)
  assert.deepEqual(c.needs.phone, ['customer'])
  assert.equal(c.cleanup[0].do, 'delete-slot-limit')
})

import { judgeConfirm } from '../src/chains/slotstate.mjs'

test('judgeConfirm: a placed order is a problem line', () => {
  const out = judgeConfirm({ flowPassed: true, failedStep: null, outcome: { placed: true, notices: [] }, label: 'Evening Slot on day 04' })
  assert.equal(out.length, 1)
  assert.match(out[0], /accepted.*Evening Slot on day 04.*must be cancelled/)
})

test('judgeConfirm: the flow reached the end without placing an order means the app refused (no problem)', () => {
  assert.deepEqual(judgeConfirm({ flowPassed: true, failedStep: null, outcome: { placed: false, notices: [] }, label: 'x' }), [])
})

test('judgeConfirm: stopping at the charges sheet with a notice on screen counts as a refusal', () => {
  const failedStep = 'Assert that "Pickup Charges applicable" is visible'
  assert.deepEqual(judgeConfirm({ flowPassed: false, failedStep, outcome: { placed: false, notices: ['Selected slot is not available'] }, label: 'x' }), [])
})

test('judgeConfirm: a flow that stopped early (for example at login) is inconclusive and throws, never a pass', () => {
  assert.throws(() => judgeConfirm({ flowPassed: false, failedStep: 'Assert that "Raise Request" is visible', outcome: { placed: false, notices: [] }, label: 'x' }), /did not reach the confirm step.*Raise Request.*inconclusive/i)
  assert.throws(() => judgeConfirm({ flowPassed: false, failedStep: 'Assert that "Pickup Charges applicable" is visible', outcome: { placed: false, notices: [] }, label: 'x' }), /inconclusive/i)
})

import { flowSawPlaced } from '../src/chains/slotstate.mjs'

test('flowSawPlaced is true when the flow completed its wait for PICKUP REQUEST PLACED (the success screen is brief)', () => {
  const steps = [
    { text: 'Assert that "Pickup Charges applicable" is visible', status: 'COMPLETED' },
    { text: 'Assert that (Optional) "PICKUP REQUEST PLACED" is visible', status: 'COMPLETED' }
  ]
  assert.equal(flowSawPlaced(steps), true)
})

test('flowSawPlaced is false when that optional wait was skipped or failed, or is missing', () => {
  assert.equal(flowSawPlaced([{ text: 'Assert that (Optional) "PICKUP REQUEST PLACED" is visible', status: 'WARNED' }]), false)
  assert.equal(flowSawPlaced([{ text: 'Assert that (Optional) "PICKUP REQUEST PLACED" is visible', status: 'SKIPPED' }]), false)
  assert.equal(flowSawPlaced([]), false)
})

import { parseServiceableBanner } from '../src/chains/slotstate.mjs'

test('parseServiceableBanner: the not-serviceable banner is read, a clean home screen is serviceable', () => {
  const banner = node({}, [node({ text: 'AREA NOT SERVICEABLE' }), node({ text: 'Sorry! Talakona Road is not yet serviceable' }), node({ text: 'Raise Request' })])
  assert.deepEqual(parseServiceableBanner(banner), { serviceable: false, banner: 'Sorry! Talakona Road is not yet serviceable' })
  const clean = node({}, [node({ text: 'Gundraysiva' }), node({ text: 'Raise Request' })])
  assert.deepEqual(parseServiceableBanner(clean), { serviceable: true, banner: null })
})

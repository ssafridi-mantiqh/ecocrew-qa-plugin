import { test } from 'node:test'
import assert from 'node:assert/strict'
import { to12h, judgeMasterSlots, judgeOverrideSlots, judgeSlotsPage } from '../src/admin/slots.mjs'

const morning = { id: 'm', label: 'Morning Slot', name: 'morningSlot', from: '10:00:00', to: '14:00:00', showFrom: '10:00 AM', showTo: '02:00 PM', priority: 1, active: true, closing_time: '300' }
const evening = { id: 'e', label: 'Evening Slot', name: 'eveningSlot', from: '15:00:00', to: '19:00:00', showFrom: '03:00 PM', showTo: '07:00 PM', priority: 3, active: true, closing_time: '600' }

test('to12h formats like the slot showFrom/showTo fields', () => {
  assert.equal(to12h('10:00:00'), '10:00 AM')
  assert.equal(to12h('14:00:00'), '02:00 PM')
  assert.equal(to12h('00:30'), '12:30 AM')
  assert.equal(to12h('12:00:00'), '12:00 PM')
})

test('judgeMasterSlots: the live pair passes; bad times, display mismatch, duplicates and no active slot are problems', () => {
  assert.deepEqual(judgeMasterSlots([morning, evening]), [])
  assert.deepEqual(judgeMasterSlots([{ ...morning, to: '09:00:00', showTo: '09:00 AM' }, { ...evening, showFrom: '04:00 PM', label: 'Morning Slot', priority: 1, closing_time: 'x' }]), [
    'Slot "Morning Slot" ends (09:00:00) before it starts (10:00:00)',
    'Slot "Morning Slot" shows from "04:00 PM" but starts at 15:00:00 (03:00 PM)',
    'Slot "Morning Slot" has a closing time that is not a number of minutes ("x")',
    'Active slot label "Morning Slot" is used twice',
    'Active slots "Morning Slot" and "Morning Slot" share priority 1'
  ])
  assert.deepEqual(judgeMasterSlots([{ ...morning, active: false }]), ['No time slot is active, so no pickup can be booked'])
})

test('judgeOverrideSlots: every Manage By Date override names an active master slot', () => {
  assert.deepEqual(judgeOverrideSlots([{ label: 'QA', slot: 'Evening Slot' }], [morning, evening]), [])
  assert.deepEqual(judgeOverrideSlots([{ label: 'Old', slot: 'Night Slot' }], [morning, evening]), ['Override "Old" is for slot "Night Slot", which is not an active master slot'])
})

test('judgeSlotsPage: the Slots page shows every active slot', () => {
  assert.deepEqual(judgeSlotsPage('Morning Slot 10:00 AM Evening Slot 03:00 PM', [morning, evening]), [])
  assert.deepEqual(judgeSlotsPage('Morning Slot', [morning, evening]), ['The Slots page does not show active slot "Evening Slot"'])
})

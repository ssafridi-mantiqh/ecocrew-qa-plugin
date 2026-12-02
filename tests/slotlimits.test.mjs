import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeSlotLimitData, parseLimitRows, parseCalendarDay, addSlotLimit, findSlotLimit } from '../src/admin/slotlimits.mjs'

test('makeSlotLimitData builds a QA- labelled override ten days ahead, Evening slot, limit 5', () => {
  const d = makeSlotLimitData('run-20261202-ab12cd', { group: 'Sanjeev Nagar', today: new Date('2026-12-02T10:00:00Z') })
  assert.deepEqual(d, { label: 'QA-ab12cd-limit', date: '2026-12-12', slot: 'Evening Slot', group: 'Sanjeev Nagar', limit: 5, comment: 'QA test override, safe to delete' })
})

test('parseLimitRows reads label, date, limit, comment and slot, and ignores spacer rows', () => {
  const rows = [['', '', '', '', '', ''], ['QA-x-limit', '2026-12-12', '5', 'c', 'Evening Slot', ''], ['Other', '12-01-2027', '10', '', 'Morning Slot', '']]
  assert.deepEqual(parseLimitRows(rows).map((r) => [r.label, r.limit, r.slot]), [['QA-x-limit', 5, 'Evening Slot'], ['Other', 10, 'Morning Slot']])
})

test('parseCalendarDay finds one day in the calendar cells as {day, first, second, limit}', () => {
  assert.deepEqual(parseCalendarDay(['29', '01 2 0 / 20', '12 0 0 / 5'], 12), { day: 12, first: 0, second: 0, limit: 5 })
  assert.equal(parseCalendarDay(['01 2 0 / 20'], 12), null)
})

function fakeDialog({ rowAppears = true } = {}) {
  const log = []
  let saved = false
  const loc = (sel) => ({
    fill: async (v) => log.push(`fill:${sel}=${v}`),
    click: async () => { log.push(`click:${sel}`); if (/Save/.test(sel)) saved = true },
    first() { return this },
    press: async () => {},
    waitFor: async () => {}
  })
  const page = {
    locator: (sel, opts) => loc(opts?.has ? `select[has]` : sel),
    keyboard: { type: async (v) => log.push(`type:${v}`), press: async (k) => log.push(`key:${k}`) },
    waitForTimeout: async () => {},
    waitForSelector: async () => {},
    evaluate: async (fn) => (fn.name === 'LIMIT_ROWS' ? (saved && rowAppears ? [['QA-x-limit', '2026-12-12', '5', 'c', 'Evening Slot', '']] : []) : null)
  }
  return { s: { goto: async (p) => log.push(`goto:${p}`), page }, log }
}
const DATA = { label: 'QA-x-limit', date: '2026-12-12', slot: 'Evening Slot', group: 'Sanjeev Nagar', limit: 5, comment: 'c' }

test('addSlotLimit fills the dialog, picks the slot and group by visible title, saves, and confirms the row is listed', async () => {
  const { s, log } = fakeDialog()
  await addSlotLimit(s, DATA)
  assert.ok(log.some((l) => l === 'fill:#SlotForm_label=QA-x-limit'))
  assert.ok(log.some((l) => l === 'type:2026-12-12'))
  assert.ok(log.some((l) => /Evening Slot/.test(l)) && log.some((l) => /Sanjeev Nagar/.test(l)))
  assert.ok(log.some((l) => l === 'fill:#SlotForm_limit=5'))
  assert.ok(log.some((l) => /Save/.test(l)))
})

test('addSlotLimit throws when the saved override never shows up in the list (it may not have been created)', async () => {
  const { s } = fakeDialog({ rowAppears: false })
  await assert.rejects(addSlotLimit(s, DATA, { listWaitMs: 50 }), /did not appear in the list/)
})

test('findSlotLimit returns the matching row or null', async () => {
  const { s } = fakeDialog()
  assert.equal(await findSlotLimit(s, 'QA-x-limit'), null)
})

import { deleteSlotLimit, readCalendarDay } from '../src/admin/slotlimits.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { fileURLToPath } from 'node:url'

test('deleteSlotLimit presses the row Delete action and confirms with Yes; it fails when the label is not listed', async () => {
  const log = []
  let gone = false
  const s = {
    goto: async () => {},
    page: {
      waitForSelector: async () => {}, waitForTimeout: async () => {},
      locator: (sel) => ({ getByRole: (_r, o) => ({ click: async () => { log.push(`${sel}>${o.name}`); gone = true }, waitFor: async () => {} }) }),
      evaluate: async (fn, arg) => {
        if (fn.name === 'LIMIT_ROWS') return gone ? [] : [['QA-x-limit', '2026-12-12', '5', 'c', 'Evening Slot', '']]
        if (fn.name === 'CLICK_ROW_ACTION') { log.push(`row:${arg.label}:${arg.action}`); return arg.label === 'QA-x-limit' }
        return null
      }
    }
  }
  await deleteSlotLimit(s, 'QA-x-limit')
  assert.ok(log.some((l) => l.startsWith('row:QA-x-limit:delete')))
  assert.ok(log.some((l) => /popconfirm.*>Yes|dialog.*>Yes|Yes/.test(l)))
  gone = false
  await assert.rejects(deleteSlotLimit(s, 'Other'), /No override labelled "Other"/)
})

test('readCalendarDay returns the day from the groups calendar, and explains when the day is not in the month on screen', async () => {
  const s = { goto: async () => {}, ensureCity: async () => {}, page: { waitForTimeout: async () => {}, waitForSelector: async () => {}, evaluate: async () => ['29', '01 2 0 / 20', '12 0 0 / 5'] } }
  assert.deepEqual(await readCalendarDay(s, 12), { day: 12, first: 0, second: 0, limit: 5 })
  await assert.rejects(readCalendarDay(s, 25), /day 25 is not on the calendar/i)
})

test('the slot limit chain ships, changes data and deletes the override in its cleanup', () => {
  const c = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY).find((x) => x.id === 'group-slot-limit-shows-in-calendar')
  assert.equal(c.needs.mutates, true)
  assert.equal(c.cleanup[0].do, 'delete-slot-limit')
  assert.ok(c.cleanup[0].how)
})

import { pickDay } from '../src/admin/slotlimits.mjs'

test('pickDay returns the entry for a date from the month API body, and fails clearly when the date is missing', () => {
  const body = { '2026-12-11': [{ g: 1 }], '2026-12-12': [{ g: 1, limit: 5 }] }
  assert.deepEqual(pickDay(body, '2026-12-12'), [{ g: 1, limit: 5 }])
  assert.throws(() => pickDay(body, '2026-12-20'), /No entry for 2026-12-20/)
  assert.throws(() => pickDay(null, '2026-12-12'), /did not return a month/i)
})

test('deleteSlotLimit checks the override is gone afterwards and throws if it is still listed', async () => {
  let deleted = false
  const s = {
    goto: async () => {},
    page: {
      waitForSelector: async () => {}, waitForTimeout: async () => {},
      locator: () => ({ getByRole: () => ({ click: async () => { deleted = false /* the click does not remove it */ } }) }),
      evaluate: async (fn) => (fn.name === 'CLICK_ROW_ACTION' ? true : fn.name === 'LIMIT_ROWS' ? (deleted ? [] : [['QA-x-limit', '2026-12-12', '5', 'c', 'Evening Slot', '']]) : null)
    }
  }
  await assert.rejects(deleteSlotLimit(s, 'QA-x-limit'), /still listed after delete/)
})

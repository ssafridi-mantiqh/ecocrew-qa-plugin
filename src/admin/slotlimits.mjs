/** Master directory > Groups / Pincodes: one-off group slot limit overrides ("Manage by date") and the group calendar. */

const LIST = '/master-directory/groups-pincodes/manage-by-date'

/** A recognisable throwaway override (default ten days ahead, a day nobody should book), Evening slot, limit 5. */
export function makeSlotLimitData(runId, { group, today = new Date(), daysAhead = 10, limit = 5 }) {
  const tag = String(runId).split('-').pop()
  const date = new Date(today.getTime() + daysAhead * 86400000).toISOString().slice(0, 10)
  return { label: `QA-${tag}-limit`, date, slot: 'Evening Slot', group, limit, comment: 'QA test override, safe to delete' }
}

/** Rows are cell arrays: [label, date, limit, comment, time slot, actions]. */
export function parseLimitRows(rows) {
  return rows.filter((c) => c[0]).map((c) => ({ label: c[0], date: c[1], limit: Number(c[2]), comment: c[3], slot: c[4] }))
}

/** One day of the group calendar ("12 0 0 / 5") as {day, first, second, limit}, or null. */
export function parseCalendarDay(cells, day) {
  for (const text of cells) {
    const m = /^(\d{1,2})\s+(\d+)\s+(\d+)\s*\/\s*(\d+)/.exec(text)
    if (m && Number(m[1]) === day) return { day, first: Number(m[2]), second: Number(m[3]), limit: Number(m[4]) }
  }
  return null
}

function LIMIT_ROWS() {
  return [...document.querySelectorAll('main tbody tr:not(.ant-table-measure-row)')]
    .map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))
    .filter((c) => c.length > 3)
}

async function openList(s) {
  await s.goto(LIST)
  await s.page.waitForSelector('main tbody', { timeout: 30000 })
  await s.page.waitForTimeout(2500)
}

/** The listed override with this label, or null. */
export async function findSlotLimit(s, label) {
  await openList(s)
  return parseLimitRows(await s.page.evaluate(LIMIT_ROWS)).find((r) => r.label === label) ?? null
}

const SELECT_OPTION = (title) => `.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option[title="${title}"]`

/** Creates an override through the Add dialog and confirms it appears in the list. CHANGES DATA: delete it afterwards. */
export async function addSlotLimit(s, data, { listWaitMs = 15000 } = {}) {
  await openList(s)
  await s.page.locator('main button:has-text("Add")').first().click()
  await s.page.waitForTimeout(2000)
  await s.page.locator('#SlotForm_label').fill(data.label)
  await s.page.locator('#SlotForm_date').click()
  await s.page.keyboard.type(data.date)
  await s.page.keyboard.press('Enter')
  await s.page.waitForTimeout(600)
  for (const [id, title] of [['SlotForm_timeslotId', data.slot], ['SlotForm_limits', data.group]]) {
    await s.page.locator('.ant-select', { has: s.page.locator(`#${id}`) }).first().click()
    await s.page.waitForTimeout(700)
    await s.page.locator(SELECT_OPTION(title)).first().click()
    await s.page.waitForTimeout(500)
  }
  await s.page.locator('#SlotForm_limit').fill(String(data.limit))
  await s.page.locator('#SlotForm_comment').fill(data.comment)
  await s.page.locator('[role="dialog"] button:has-text("Save")').first().click()
  const deadline = Date.now() + listWaitMs
  while (Date.now() < deadline) {
    await s.page.waitForTimeout(1500)
    if (parseLimitRows(await s.page.evaluate(LIMIT_ROWS)).some((r) => r.label === data.label)) return
  }
  throw new Error(`Override "${data.label}" did not appear in the list after Save, so it may not have been created`)
}

function CLICK_ROW_ACTION({ label, action }) {
  const row = [...document.querySelectorAll('main tbody tr:not(.ant-table-measure-row)')].find((r) => r.querySelectorAll('td')[0]?.innerText.trim() === label)
  if (!row) return false
  const cell = row.querySelector('td:last-child')
  const items = [...cell.querySelectorAll('button, a, [role="button"], svg')]
  const match = items.find((e) => new RegExp(action, 'i').test(`${e.getAttribute('aria-label') ?? ''} ${e.title ?? ''} ${e.innerText ?? ''} ${String(e.className?.baseVal ?? e.className)}`)) ?? items[items.length - 1]
  if (!match) return false
  match.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  return true
}

/**
 * Deletes the override with this label through the row's delete action and the Are-you-sure popover. Verified live 2026-12-02 (the row action is
 * found by its name, else the last icon of the row); it re-reads the list and throws if the override is still there.
 */
export async function deleteSlotLimit(s, label) {
  await openList(s)
  if (!(await s.page.evaluate(CLICK_ROW_ACTION, { label, action: 'delete|remove|trash' }))) throw new Error(`No override labelled "${label}" is listed, so nothing was deleted`)
  await s.page.waitForTimeout(1000)
  await s.page.locator('.ant-popconfirm, [role="dialog"]').getByRole('button', { name: /^(Yes|Delete|OK)$/ }).click()
  await s.page.waitForTimeout(2500)
  if (parseLimitRows(await s.page.evaluate(LIMIT_ROWS)).some((r) => r.label === label)) throw new Error(`Override "${label}" is still listed after delete`)
}

/** The group calendar cell for one day of the month on screen, as {day, first, second, limit}. */
export async function readCalendarDay(s, day) {
  await s.goto('/master-directory/groups-pincodes')
  await s.page.waitForSelector('tbody td', { timeout: 30000 })
  await s.page.waitForTimeout(6000)
  const cells = await s.page.evaluate(() => [...document.querySelectorAll('tbody td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean))
  const hit = parseCalendarDay(cells, day)
  if (!hit) throw new Error(`Day ${day} is not on the calendar for the month on screen (it may fall in next month)`)
  return hit
}

/** One date's entry from the month API body ({ "2026-12-12": [...] }). */
export function pickDay(body, date) {
  if (!body || typeof body !== 'object') throw new Error('The month API did not return a month')
  if (!(date in body)) throw new Error(`No entry for ${date} in the month API response`)
  return body[date]
}

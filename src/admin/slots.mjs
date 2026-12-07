/** Slots: the master time slots (/time-slot) the apps offer, their display times, and the Manage By Date overrides that name them. Read-only. */
import { capturePageApi } from './pageapi.mjs'
import { classifyPage } from './roles.mjs'
import { parseLimitRows } from './slotlimits.mjs'

/** "14:00:00" -> "02:00 PM", the format of a slot's showFrom/showTo (what the apps print). */
export function to12h(hms) {
  const [h, m] = String(hms).split(':').map(Number)
  return `${String(h % 12 || 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

const minutes = (hms) => { const [h, m] = String(hms).split(':').map(Number); return h * 60 + m }

/** Master slots: valid times, display copies equal the times, closing time a number, active labels and priorities unique, one active at least. */
export function judgeMasterSlots(slots) {
  const problems = []
  for (const s of slots) {
    const name = s.label || s.name || s.id
    if (!String(s.label ?? '').trim() || !String(s.name ?? '').trim()) problems.push(`Slot ${s.id} has no label or name`)
    if (minutes(s.to) <= minutes(s.from)) problems.push(`Slot "${name}" ends (${s.to}) before it starts (${s.from})`)
    if (s.showFrom !== to12h(s.from)) problems.push(`Slot "${name}" shows from "${s.showFrom}" but starts at ${s.from} (${to12h(s.from)})`)
    if (s.showTo !== to12h(s.to)) problems.push(`Slot "${name}" shows to "${s.showTo}" but ends at ${s.to} (${to12h(s.to)})`)
    if (!/^\d+$/.test(String(s.closing_time ?? ''))) problems.push(`Slot "${name}" has a closing time that is not a number of minutes ("${s.closing_time}")`)
  }
  const active = slots.filter((s) => s.active)
  if (!active.length) return [...problems, 'No time slot is active, so no pickup can be booked']
  active.forEach((s, i) => {
    if (active.findIndex((o) => o.label === s.label) !== i) problems.push(`Active slot label "${s.label}" is used twice`)
    const other = active.find((o, j) => j < i && o.priority === s.priority)
    if (other) problems.push(`Active slots "${other.label}" and "${s.label}" share priority ${s.priority}`)
  })
  return problems
}

/** Manage By Date overrides ({label, slot}) name only active master slots. */
export function judgeOverrideSlots(overrides, slots) {
  const labels = new Set(slots.filter((s) => s.active).map((s) => s.label))
  return overrides.filter((o) => !labels.has(o.slot)).map((o) => `Override "${o.label}" is for slot "${o.slot}", which is not an active master slot`)
}

/** The Slots page lists every active slot by label. */
export function judgeSlotsPage(text, slots) {
  return slots.filter((s) => s.active && !text.includes(s.label)).map((s) => `The Slots page does not show active slot "${s.label}"`)
}

/**
 * Master slots from the API the Slots page loads; the page itself when this admin may open it (the role may not grant Slots:
 * then only the API and the overrides are checked); then the Manage By Date overrides.
 */
export async function checkSlots(s) {
  const { slots } = await capturePageApi(s, { slots: (u) => /\/time-slot(\?|$)/.test(u) }, () => s.goto('/time-slots/list-time-slots'))
  const list = Array.isArray(slots.body) ? slots.body : slots.body.result ?? slots.body.data ?? []
  const problems = judgeMasterSlots(list)
  await s.page.waitForTimeout(2000)
  const text = await s.page.evaluate(() => document.body.innerText)
  if (classifyPage({ url: s.page.url(), text }) === 'loads') problems.push(...judgeSlotsPage(text, list))
  await s.goto('/master-directory/groups-pincodes/manage-by-date')
  await s.page.waitForSelector('main tbody', { timeout: 30000 })
  await s.page.waitForTimeout(2500)
  const rows = await s.page.evaluate(() => [...document.querySelectorAll('main tbody tr:not(.ant-table-measure-row)')].map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())).filter((c) => c.length > 3))
  problems.push(...judgeOverrideSlots(parseLimitRows(rows), list))
  return problems
}

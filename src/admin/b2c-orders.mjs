/**
 * Pickup orders (B2C) > Ongoing / Completed / Cancelled and the OCC details page, against the /order API the lists load.
 * The lists ask for one slot at a time (slotId; Morning first), so every slot is read on its own. Read-only.
 */
import { NotApplicable } from '../not-applicable.mjs'
import { capturePageApi, readTableRows } from './pageapi.mjs'
import { B2B_STATUSES, judgeB2bLists } from './b2b.mjs'

const clean = (v) => String(v ?? '').trim()
const last4 = (v) => clean(v).slice(-4)

/** The fields judgeB2bLists reads (B2C keeps the slot in timeslot_id). Completed holds un_loaded, Cancelled cancelled, as for B2B. */
export const toListOrder = (o) => ({ id: o.id, status: o.status, timeSlotId: o.timeslot_id?.id })

/** One slot of one list: the count the API reports equals the rows it returned (judgeB2bLists compares the badge with the rows). */
export function judgeSlotCount(status, badge, paginationCount, rows) {
  return Number(paginationCount) === rows ? [] : [`${status} ${badge.label}: the API says ${paginationCount} orders but returned ${rows}`]
}

/** Table rows ([Sl, Username, Mobile, ...]) against the API page they came from. */
export function judgeB2cTable(status, apiOrders, uiRows) {
  const problems = uiRows.length === apiOrders.length ? [] : [`${status} shows ${uiRows.length} rows but its API page has ${apiOrders.length}`]
  const byMobile = new Map(uiRows.map((r) => [r[2], r]))
  for (const o of apiOrders) {
    const row = byMobile.get(clean(o.userId?.mobile))
    if (!row) { problems.push(`${status} order ${o.id} (mobile ending ${last4(o.userId?.mobile)}) is in the API page but not in the table`); continue }
    const name = clean(o.userId?.name) || '-'
    if (row[1] !== name) problems.push(`${status} order ${o.id}: the table shows user "${row[1]}" but the API has "${name}"`)
  }
  return problems
}

/** The OCC details page of a listed order: its address carries the order id, and it shows the customer's mobile and the slot. */
export function judgeOccDetail(order, { url, text }) {
  const problems = []
  if (!String(url).includes(order.id)) problems.push(`OCC page address ${url} does not carry order ${order.id}`)
  if (order.userId?.mobile && !text.includes(clean(order.userId.mobile))) problems.push(`OCC page for order ${order.id} does not show the customer mobile ending ${last4(order.userId.mobile)}`)
  if (order.timeslot_id?.label && !text.includes(order.timeslot_id.label)) problems.push(`OCC page for order ${order.id} does not show the slot "${order.timeslot_id.label}"`)
  return problems
}

/** Every order of one list and slot, page by page (limit 1000). */
async function allOrders(list, slotId) {
  const out = []
  for (let page = 1; page <= 50; page++) {
    const b = await list.refetch({ params: { slotId, page, limit: 1000 } })
    out.push(...(b.order ?? []))
    if ((b.order ?? []).length < 1000) return { orders: out, paginationCount: b.paginationCount }
  }
  throw new Error('More than 50,000 orders in one list and slot: too many to read')
}

/** The three lists (every slot, every order of the city), the first list page against the table, and one Ongoing order's OCC page. */
export async function checkB2cOrders(s, { city } = {}) {
  if (city) { await s.goto('/pickup-schedule/list-pickup-schedule/Ongoing'); await s.ensureCity(city) }
  const lists = {}
  const problems = []
  let firstOngoing = null
  for (const status of B2B_STATUSES) {
    const { list } = await capturePageApi(s, { list: (u) => u.includes('/order?') && u.includes(`status=${status}`) }, () => s.goto(`/pickup-schedule/list-pickup-schedule/${status}`))
    const badges = list.body.totalOrder ?? []
    const orders = []
    for (const badge of badges) {
      const slot = await allOrders(list, badge.id)
      problems.push(...judgeSlotCount(status, badge, slot.paginationCount, slot.orders.length))
      orders.push(...slot.orders)
    }
    lists[status] = { orders: orders.map(toListOrder), totalOrder: badges }
    const page = list.body.order ?? []
    if (page.length) problems.push(...judgeB2cTable(status, page, await readTableRows(s, { minCells: 10 })))
    if (status === 'Ongoing') firstOngoing = page[0] ?? orders[0] ?? null
  }
  problems.unshift(...judgeB2bLists(lists))
  if (B2B_STATUSES.every((st) => !lists[st].orders.length)) throw new NotApplicable(`No pickup orders in ${city || 'the selected city'}`)
  if (firstOngoing) {
    await s.goto(`/pickup-schedule/occ-info-details/${firstOngoing.id}/${firstOngoing.timeslot_id?.id}`)
    await s.page.waitForTimeout(4000)
    // the redesigned OCC page (cmpPickups/components/OCC/OCC.tsx) shows name, mobile and email in read-only inputs, which innerText leaves out
    const text = await s.page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('input, textarea')].map((i) => i.value)].join('\n'))
    problems.push(...judgeOccDetail(firstOngoing, { url: s.page.url(), text }))
  }
  return problems
}

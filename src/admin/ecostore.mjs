/** Eco store: the orders lists (one tab per status), an order's details page, and the Cancel eco store reasons. All read-only. */
import { NotApplicable } from '../not-applicable.mjs'

const BASE = '/eco-store-orders/list-orders/'
const PAGE_SIZE = 100 // the lists ask the API for 100 rows a page (limit=100)

/** The tabs: the path under the list page and the status the API filters on. Replacement tabs have no detail stepper. */
export const ECO_TABS = [
  { path: 'user_order_received', status: 'user_order_received', step: 'Order placed' },
  { path: 'vendor_order_placed', status: 'vendor_order_placed', step: 'Vendor order placed' },
  { path: 'items_received', status: 'items_received', step: 'Ordered items received in warehouse' },
  { path: 'executive_assigned', status: 'executive_assigned', step: 'Delivery executive assigned' },
  { path: 'executive_out_for_delivery', status: 'executive_out_for_delivery', step: 'Out for Delivery' },
  { path: 'order_delivered', status: 'order_delivered', step: 'Order Delivered successfully' },
  { path: 'cancelled', status: 'cancelled', step: null },
  { path: 'replacement-orders/replace_requested', status: 'replace_requested', step: null },
  { path: 'replacement-orders/replaced', status: 'replaced', step: null }
]

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()
// the table writes "-" where an order has no value (OBSERVED: a customer with no name)
const cell = (v) => (clean(v) === '-' ? '' : clean(v))

/**
 * Problems across the tabs. Each tab is {status, total, items (API rows, page 1), ui: {rows: [cells], pages}}.
 * Checks: every row carries the tab's status, rows match the page size and the total, no order sits on two tabs,
 * the table shows the same rows (name, mobile) as the API and one status label, the pager has enough pages.
 */
export function judgeEcoTabs(tabs) {
  const problems = []
  const seenOn = new Map()
  const labels = new Map()
  for (const t of tabs) {
    const items = t.items ?? []
    const total = Number(t.total)
    if (!Number.isFinite(total)) { problems.push(`${t.status}: the API gave no total`); continue }
    if (items.length !== Math.min(total, PAGE_SIZE)) problems.push(`${t.status}: total is ${total} but the first page has ${items.length} rows (expected ${Math.min(total, PAGE_SIZE)})`)
    const ids = new Set()
    for (const it of items) {
      if (it.status !== t.status) problems.push(`${t.status}: order ${it.id} has status "${it.status}" so it should not be on this tab`)
      if (ids.has(it.id)) problems.push(`${t.status}: order ${it.id} is listed twice`)
      ids.add(it.id)
      if (seenOn.has(it.id) && seenOn.get(it.id) !== t.status) problems.push(`Order ${it.id} is on both ${seenOn.get(it.id)} and ${t.status}`)
      seenOn.set(it.id, t.status)
    }
    const rows = t.ui?.rows ?? []
    if (rows.length !== items.length) problems.push(`${t.status}: the table shows ${rows.length} rows but the API returned ${items.length}`)
    rows.slice(0, items.length).forEach((cells, i) => {
      const it = items[i]
      if (cell(cells[1]) !== clean(it.user?.name)) problems.push(`${t.status} row ${i + 1}: shows customer "${clean(cells[1])}" but the order's customer is "${clean(it.user?.name)}"`)
      if (cell(cells[2]) !== clean(it.user?.mobile)) problems.push(`${t.status} row ${i + 1}: shows mobile "${clean(cells[2])}" but the order's mobile is "${clean(it.user?.mobile)}"`)
    })
    const shown = new Set(rows.map((c) => clean(c[6])))
    if (shown.size > 1) problems.push(`${t.status}: rows show different status labels (${[...shown].join(', ')})`)
    for (const l of shown) {
      if (l && labels.has(l) && labels.get(l) !== t.status) problems.push(`Tabs ${labels.get(l)} and ${t.status} show the same status label "${l}"`)
      if (l) labels.set(l, t.status)
    }
    const needPages = Math.ceil(total / PAGE_SIZE)
    if (t.ui && needPages > 1 && t.ui.pages < needPages) problems.push(`${t.status}: ${total} orders need ${needPages} pages but the pager shows ${t.ui.pages}`)
  }
  return [...new Set(problems)]
}

/**
 * Problems comparing one list row (API item) with its detail API body and what the details page shows.
 * page: {name, mobile (input values), activeStep (label of the highlighted step or null), text (page text)}.
 */
export function judgeEcoDetail(item, detail, page, tab) {
  const problems = []
  const at = `${tab.status} order ${item.id}`
  if (!detail || detail.order_id !== item.id) return [`${at}: the details API answered for a different order`]
  if (detail.order_status !== item.status) problems.push(`${at}: list says "${item.status}" but details say "${detail.order_status}"`)
  if (clean(detail.user_name) !== clean(item.user?.name)) problems.push(`${at}: list customer "${clean(item.user?.name)}" but details "${clean(detail.user_name)}"`)
  if (clean(detail.user_mobile) !== clean(item.user?.mobile)) problems.push(`${at}: list mobile "${clean(item.user?.mobile)}" but details "${clean(detail.user_mobile)}"`)
  if (clean(detail.product_name) !== clean(item.product?.name)) problems.push(`${at}: list product "${clean(item.product?.name)}" but details "${clean(detail.product_name)}"`)
  if (clean(detail.delivery_name) !== clean(item.deliveryExecutive?.name)) problems.push(`${at}: list delivery executive "${clean(item.deliveryExecutive?.name)}" but details "${clean(detail.delivery_name)}"`)
  if (Number(detail.order_qty) !== Number(item.qty)) problems.push(`${at}: list quantity ${item.qty} but details ${detail.order_qty}`)
  if (clean(page.name) !== clean(detail.user_name)) problems.push(`${at}: the page shows customer "${clean(page.name)}" but its data says "${clean(detail.user_name)}"`)
  if (clean(page.mobile) !== clean(detail.user_mobile)) problems.push(`${at}: the page shows mobile "${clean(page.mobile)}" but its data says "${clean(detail.user_mobile)}"`)
  if (tab.step && page.activeStep !== tab.step) problems.push(`${at}: the progress bar highlights "${page.activeStep}" but the status is ${tab.status} (expected "${tab.step}")`)
  if (tab.status === 'cancelled') {
    if (!/Order got cancelled/i.test(page.text ?? '')) problems.push(`${at}: a cancelled order's page does not say "Order got cancelled"`)
    if (detail.c_reason && !clean(page.text).includes(clean(detail.c_reason))) problems.push(`${at}: the page does not show the cancellation reason "${clean(detail.c_reason)}"`)
  }
  return problems
}

/** Problems in one cancel-reason list for a role ('admin' or 'user'): empty, blank, deleted, wrong role, duplicate, none usable. */
export function judgeCancelReasons(list, role) {
  if (!Array.isArray(list) || !list.length) return [`There are no ${role} cancel reasons, so a cancellation cannot pick one`]
  const problems = []
  const seen = new Set()
  for (const r of list) {
    const text = clean(r?.reason)
    if (!text) problems.push(`A ${role} cancel reason is blank (id ${r?.id})`)
    if (r?.is_deleted) problems.push(`${role} reason "${text}" is deleted but still listed`)
    if (r?.role && r.role !== role) problems.push(`${role} list contains "${text}", which belongs to role ${r.role}`)
    const key = text.toLowerCase()
    if (text && seen.has(key)) problems.push(`${role} reason "${text}" is listed more than once`)
    seen.add(key)
  }
  if (!list.some((r) => r?.active && !r?.is_deleted && clean(r?.reason))) problems.push(`Every ${role} cancel reason is inactive, so none can be offered`)
  return problems
}

/** Problems comparing the API list with the table the page shows for that role (names, same order-insensitive set). */
export function judgeCancelTable(list, uiReasons, role) {
  const api = (list ?? []).filter((r) => !r.is_deleted).map((r) => clean(r.reason)).sort()
  const ui = uiReasons.map(clean).sort()
  return JSON.stringify(api) === JSON.stringify(ui) ? [] : [`${role} reasons: the table shows ${ui.length} (${ui.join(' | ')}) but the API has ${api.length} (${api.join(' | ')})`]
}

function READ_LIST() {
  const rows = [...document.querySelectorAll('main tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)')]
    .map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))
    .filter((c) => c.length > 2)
  const pages = Math.max(1, ...[...document.querySelectorAll('.ant-pagination-item')].map((e) => Number(e.title || e.innerText)).filter(Number.isFinite))
  return { rows, pages }
}

/** Opens each status tab as the admin and returns {status, total, items, ui}. */
export async function readEcoTabs(session) {
  const out = []
  for (const tab of ECO_TABS) {
    const res = await session.waitForResponse('/ecostore/orders?', () => session.goto(BASE + tab.path))
    const body = await res.json()
    await session.page.waitForSelector('main tbody tr:not(.ant-table-measure-row) td, main .ant-empty, main .ant-table-placeholder', { timeout: 30000 })
    await session.page.waitForTimeout(1200)
    out.push({ ...tab, total: body.total, items: body.result ?? [], ui: await session.page.evaluate(READ_LIST) })
  }
  return out
}

/** Checks the Eco store orders tabs agree with each other and with the API; NotApplicable when no tab has orders. */
export async function checkEcoStoreTabs(session) {
  const tabs = await readEcoTabs(session)
  if (tabs.every((t) => !t.items.length)) throw new NotApplicable('the Eco store orders lists are all empty on this environment')
  return judgeEcoTabs(tabs)
}

/** Opens the details page of the first `perTab` orders of each tab and compares it with the list row. Read-only (never presses Update). */
export async function checkEcoStoreDetails(session, { perTab = 2 } = {}) {
  const tabs = (await readEcoTabs(session)).filter((t) => t.items.length)
  if (!tabs.length) throw new NotApplicable('the Eco store orders lists are all empty on this environment')
  const problems = []
  for (const t of tabs) {
    for (const item of t.items.slice(0, perTab)) {
      const res = await session.waitForResponse(`/ecostore/orders/${item.id}`, () => session.goto(`/eco-store-orders/eco-order-details/${item.id}`))
      const detail = await res.json()
      await session.page.waitForSelector('main input', { timeout: 30000 })
      await session.page.waitForTimeout(1500)
      const page = await session.page.evaluate(() => {
        const inputs = [...document.querySelectorAll('main input')].map((i) => i.value)
        return { name: inputs[0], mobile: inputs[1], activeStep: document.querySelector('.ant-steps-item-active')?.innerText.replace(/\s+/g, ' ').trim() ?? null, text: document.querySelector('main').innerText }
      })
      problems.push(...judgeEcoDetail(item, detail, page, t))
    }
  }
  return [...new Set(problems)]
}

/**
 * Reads a Master directory > Cancellation reason page (Admin and User reasons) from the API and the table, and returns the problems.
 * Cancel eco store uses /store-cancellation-reason/all, Cancel Pickup orders /cancellation-reason/all: same shape, same rules.
 */
export async function checkCancelReasons(session, { path, api }) {
  const first = await session.waitForResponse(api, () => session.goto(path))
  const authorization = (await first.request().allHeaders()).authorization
  const problems = []
  for (const role of ['admin', 'user']) {
    const u = new URL(first.url())
    u.searchParams.set('role', role)
    const res = await session.context.request.get(u.toString(), { headers: { authorization } })
    if (!res.ok()) { problems.push(`The ${role} cancel reasons API answered ${res.status()}`); continue }
    const list = (await res.json()).result
    problems.push(...judgeCancelReasons(list, role))
    await session.page.getByRole('tab', { name: role === 'admin' ? 'Admin reasons' : 'User reasons' }).click()
    // the tab loads its rows after the click: wait until it shows as many as the API holds (up to 15 s) instead of a fixed pause,
    // which read an empty User tab now and then (OBSERVED 2026-12-07)
    const want = (list ?? []).filter((r) => !r.is_deleted).length
    let ui = []
    for (let waited = 0; waited <= 15000; waited += 500) {
      ui = await session.page.evaluate(() => [...document.querySelectorAll('main .ant-tabs-tabpane-active tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)')].map((r) => r.querySelectorAll('td')[1]?.innerText ?? '').filter(Boolean))
      if (ui.length >= want) break
      await session.page.waitForTimeout(500)
    }
    problems.push(...judgeCancelTable(list, ui, role))
  }
  return problems
}

/** Master directory > Cancel eco store. */
export const checkEcoCancelReasons = (session) => checkCancelReasons(session, { path: '/master-directory/cancellation-reason/c-eco-store', api: '/store-cancellation-reason/all' })

/** Master directory > Cancel Pickup orders (the route is spelled c-pickeup in web-admin). */
export const checkPickupCancelReasons = (session) => checkCancelReasons(session, { path: '/master-directory/cancellation-reason/c-pickeup', api: '/cancellation-reason/all' })

/**
 * B2B pickups (Web Admin > B2B pickups > Ongoing / Completed / Cancelled). The lists are fed by
 * /business/order/admin-business-orders (status, slotId, search, city, page, limit); a row's View opens
 * /business-pickup-schedule/business-order-details/<orderId>/<slotId>. The checks read what the page itself requested, so the address and sign-in
 * are the admin's own, and compare lists with each other, rows with their details page, and the search box with the data.
 */
import { NotApplicable } from '../not-applicable.mjs'

export const B2B_STATUSES = ['Ongoing', 'Completed', 'Cancelled']
const LIST_PATH = (status) => `/business-pickup-schedule/b2b-list-pickup-schedule/${status}`
const API = '/business/order/admin-business-orders'
const ROWS = 'main tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)'

// Order statuses the API stores, and the text the list shows for them. Other statuses (assigned, inProgress, ...) are not checked for text.
const STATUS_TEXT = { placed: 'Order placed', closed: 'Order closed by pickup executive', un_loaded: 'Warehouse manager unloaded order', cancelled: 'Order cancelled' }

const mobileOf = (o) => String(o?.userBusinessDetails?.userDetails?.mobile ?? '')
const nameOf = (o) => String(o?.userBusinessDetails?.userDetails?.name ?? '')
const businessOf = (o) => String(o?.userBusinessDetails?.name ?? '')
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/**
 * Problems across the three lists, each `{orders, paginationCount, totalOrder}` read without a slot filter and across every page:
 * an order is listed once and in one list only, the list matches its status (cancelled in Cancelled, unloaded in Completed, neither in Ongoing),
 * the count the API reports equals the rows it returned, and each slot's badge equals that slot's rows.
 */
export function judgeB2bLists(lists) {
  const problems = []
  const where = new Map()
  for (const status of B2B_STATUSES) {
    const { orders = [], paginationCount, totalOrder = [] } = lists[status] ?? {}
    const seen = new Set()
    for (const o of orders) {
      if (seen.has(o.id)) problems.push(`${status}: order ${o.id} is listed more than once`)
      seen.add(o.id)
      if (where.has(o.id) && where.get(o.id) !== status) problems.push(`Order ${o.id} is in both ${where.get(o.id)} and ${status}`)
      where.set(o.id, status)
      if (status === 'Cancelled' && o.status !== 'cancelled') problems.push(`Cancelled list has order ${o.id} with status "${o.status}"`)
      if (status === 'Completed' && o.status !== 'un_loaded') problems.push(`Completed list has order ${o.id} with status "${o.status}"`)
      if (status === 'Ongoing' && (o.status === 'cancelled' || o.status === 'un_loaded')) problems.push(`Ongoing list has order ${o.id} that is already ${o.status}`)
    }
    if (paginationCount !== undefined && Number(paginationCount) !== seen.size) problems.push(`${status}: the API says ${paginationCount} orders but returned ${seen.size}`)
    for (const t of totalOrder) {
      const rows = orders.filter((o) => o.timeSlotId === t.id).length
      if (Number(t.totalorder) !== rows) problems.push(`${status}: the ${t.label} badge says ${t.totalorder} but ${rows} rows are in that slot`)
    }
  }
  return [...new Set(problems)]
}

/** Problems between one list row's cells (text of each td) and the order the API returned for it. */
export function judgeListRow(cells, order) {
  const problems = []
  const text = cells.map(norm)
  const has = (v) => !v || text.some((c) => c.includes(norm(v)))
  if (!has(businessOf(order))) problems.push(`List row does not show the business "${businessOf(order)}"`)
  if (!has(nameOf(order))) problems.push(`List row does not show the user "${nameOf(order)}"`)
  if (!has(mobileOf(order))) problems.push(`List row does not show the mobile ${mobileOf(order)}`)
  if (order.executiveDetails?.name && !has(order.executiveDetails.name)) problems.push(`List row does not show the executive "${order.executiveDetails.name}"`)
  if (STATUS_TEXT[order.status] && !has(STATUS_TEXT[order.status])) problems.push(`Status "${order.status}" should read "${STATUS_TEXT[order.status]}" in the list`)
  return problems
}

/** Problems between an order from the API and its details page (`values` = every field value and selected text on it, `url` = the page address). */
export function judgeDetail(order, { url, values }) {
  const problems = []
  const have = (v) => values.some((x) => norm(x).includes(norm(v)))
  if (!String(url).includes(order.id)) problems.push(`Details page address ${url} does not carry the order id ${order.id}`)
  if (order.timeSlotId && !String(url).includes(order.timeSlotId)) problems.push('Details page address does not carry the slot id')
  const expect = [
    ['customer name', nameOf(order)],
    ['customer mobile', mobileOf(order)],
    ['business name', businessOf(order)],
    ['address', order.userBusinessDetails?.addressDetails?.fullAddress],
    ['pickup date', order.pickupDate],
    ['slot', order.timeSlotDetails?.label],
    ['pickup executive', order.executiveDetails?.name]
  ]
  for (const [what, v] of expect) if (v && !have(v)) problems.push(`Details page does not show the ${what} "${v}" that the list has`)
  return problems
}

/** Problems in a mobile search: every row belongs to the mobile, and the rows are exactly the ones the data has (`expectedIds`). */
export function judgeSearch(mobile, returned, expectedIds) {
  const problems = []
  for (const o of returned) if (!mobileOf(o).includes(mobile)) problems.push(`Searching ${mobile} returned order ${o.id} of mobile ${mobileOf(o)}`)
  const ids = new Set(returned.map((o) => o.id))
  for (const id of expectedIds) if (!ids.has(id)) problems.push(`Searching ${mobile} did not return order ${id}, which has that mobile`)
  return [...new Set(problems)]
}

/** Problems when the page shows a different number of rows than its own API call returned. */
export function judgeRendered(status, shown, returned) {
  return shown === returned ? [] : [`${status}: the page shows ${shown} rows but its API call returned ${returned}`]
}

// ---- Playwright readers ----

const adminOrdersUrl = (url, status, extra = {}) => {
  const u = new URL(url)
  u.searchParams.set('status', status)
  u.searchParams.delete('slotId')
  u.searchParams.delete('search')
  u.searchParams.set('limit', '100')
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v)
  return u.toString()
}

/** Opens one list as the admin in `city` and returns what the page itself asked for and got: {url, auth, body}. */
export async function openList(session, status, city) {
  const seen = []
  const listen = async (r) => {
    if (!r.url().includes(API)) return
    try { seen.push({ url: r.url(), request: r.request(), body: await r.json() }) } catch {}
  }
  session.page.on('response', listen)
  try {
    await session.goto(LIST_PATH(status))
    if (city) await session.ensureCity(city)
    await session.page.waitForTimeout(3500)
    // the sandbox is sometimes slow: give the call a little longer, then load the page once more before giving up
    for (let waited = 0; !seen.length && waited < 10000; waited += 1000) await session.page.waitForTimeout(1000)
    if (!seen.length) {
      await session.page.reload()
      if (city) await session.ensureCity(city)
      for (let waited = 0; !seen.length && waited < 15000; waited += 1000) await session.page.waitForTimeout(1000)
    }
  } finally {
    session.page.off('response', listen)
  }
  const last = seen.at(-1)
  if (!last) throw new Error(`The ${status} list never asked for its orders`)
  return { url: last.url, auth: (await last.request.allHeaders()).authorization, body: last.body }
}

async function fetchJson(session, url, auth) {
  const res = await session.context.request.get(url, { headers: { authorization: auth } })
  if (!res.ok()) throw new Error(`${url} answered ${res.status()}`)
  return res.json()
}

/** Every order of one list in the city of `ref` (a result of openList), across all pages and slots. */
export async function fetchAll(session, ref, status, { maxPages = 30 } = {}) {
  const orders = []
  let first = null
  for (let page = 1; page <= maxPages; page++) {
    const body = await fetchJson(session, adminOrdersUrl(ref.url, status, { page: String(page) }), ref.auth)
    first ??= body
    if (!body.order?.length) break
    orders.push(...body.order)
  }
  return { orders, paginationCount: first?.paginationCount, totalOrder: first?.totalOrder ?? [] }
}

/**
 * Finds a city that has B2B orders (the current one first; the configured city may have none) and reads its three lists in full.
 * Throws NotApplicable when no city has any. Leaves the header on the city it started on.
 */
export async function readB2bData(session) {
  const start = await session.currentCity()
  const options = await session.cityOptions()
  const candidates = [start, ...options.filter((c) => c !== start)].filter(Boolean)
  try {
    for (const city of candidates) {
      const ref = await openList(session, 'Ongoing', city)
      const lists = {}
      for (const status of B2B_STATUSES) lists[status] = await fetchAll(session, ref, status)
      if (B2B_STATUSES.some((s) => lists[s].orders.length)) return { city, ref, lists }
    }
  } finally {
    if (start && (await session.currentCity()) !== start) await session.ensureCity(start)
  }
  throw new NotApplicable(`no city (${candidates.join(', ')}) has any B2B pickup order, so there is nothing to check`)
}

async function renderedRows(page, expected, timeoutMs = 20000) {
  let n = 0
  for (let waited = 0; waited < timeoutMs; waited += 1000) {
    n = await page.locator(ROWS).evaluateAll((rs) => rs.filter((r) => r.querySelector('td') && !/^No data$/i.test(r.innerText.trim())).length)
    if (n === expected) return n
    await page.waitForTimeout(1000)
  }
  return n
}

/** Chain verb: the three lists agree with each other and with their badges, and each page shows the rows its API call returned. */
export async function checkB2bListsConsistent(session) {
  const { city, lists } = await readB2bData(session)
  const problems = judgeB2bLists(lists)
  const start = await session.currentCity()
  try {
    for (const status of B2B_STATUSES) {
      const opened = await openList(session, status, city)
      problems.push(...judgeRendered(`${city} ${status}`, await renderedRows(session.page, opened.body.order?.length ?? 0), opened.body.order?.length ?? 0))
    }
  } finally {
    if (start && (await session.currentCity()) !== start) await session.ensureCity(start)
  }
  return [...new Set(problems)]
}

/** Values of every field and selected text on an order details page. */
const readDetailValues = (page) =>
  page.evaluate(() => [...document.querySelectorAll('main input, main textarea, main .ant-select-selection-item')].map((e) => e.value || e.innerText || '').filter(Boolean))

/** Chain verb: the first row of each list opens its details page (View), and further orders of other statuses open by address; each shows the same customer, date, slot and executive. */
export async function checkB2bDetailMatchesList(session, { limit = 6 } = {}) {
  const { city, lists } = await readB2bData(session)
  const start = await session.currentCity()
  const problems = []
  try {
    // the first row of each list, then the first Ongoing row of each other order status (placed, assigned, closed, ...), each opened with View.
    // Opening a details page by address is avoided: the app forgets the header city on a fresh load and then shows an empty page.
    const targets = B2B_STATUSES.map((status) => ({ status, index: 0 }))
    const first = await openList(session, 'Ongoing', city)
    const kinds = new Set(first.body.order?.[0] ? [first.body.order[0].status] : [])
    ;(first.body.order ?? []).forEach((o, index) => {
      if (kinds.has(o.status) || targets.length >= limit) return
      kinds.add(o.status)
      targets.push({ status: 'Ongoing', index })
    })
    for (const { status, index } of targets) {
      const opened = await openList(session, status, city)
      const row = opened.body.order?.[index]
      if (!row) continue
      await renderedRows(session.page, opened.body.order.length)
      const tr = session.page.locator(ROWS).nth(index)
      problems.push(...judgeListRow(await tr.locator('td').allInnerTexts(), row).map((p) => `${status} row ${index + 1}: ${p}`))
      await tr.locator('td').last().getByText('View').click()
      await session.page.waitForURL(/business-order-details/, { timeout: 30000 })
      await session.page.waitForTimeout(3000)
      problems.push(...judgeDetail(row, { url: session.page.url(), values: await readDetailValues(session.page) }).map((p) => `${status} row ${index + 1} (${row.status}): ${p}`))
    }
  } finally {
    if (start && (await session.currentCity()) !== start) await session.ensureCity(start)
  }
  return [...new Set(problems)]
}

/** Chain verb: searching a customer's mobile in the list box returns exactly that customer's orders (of the list's slot) and the page shows them. */
export async function checkB2bSearchByMobile(session) {
  const { city, lists } = await readB2bData(session)
  const start = await session.currentCity()
  const problems = []
  try {
    const status = B2B_STATUSES.find((s) => lists[s].orders.length)
    const opened = await openList(session, status, city)
    const source = opened.body.order?.[0] ?? lists[status].orders[0]
    const mobile = mobileOf(source)
    if (!/^\d{10}$/.test(mobile)) throw new NotApplicable('the first B2B order has no 10-digit customer mobile to search for')
    const slot = new URL(opened.url).searchParams.get('slotId')
    const expectedIds = lists[status].orders.filter((o) => mobileOf(o) === mobile && (!slot || o.timeSlotId === slot)).map((o) => o.id)
    const box = session.page.locator('main input[placeholder*="earch" i]')
    if ((await box.count()) !== 1) return [`${status}: the list has no single search box`]
    const response = await session.waitForResponse(`search=${mobile}`, async () => {
      await box.first().fill(mobile)
      await session.page.keyboard.press('Enter')
    })
    const body = await response.json()
    problems.push(...judgeSearch(mobile, body.order ?? [], expectedIds))
    problems.push(...judgeRendered(`${status} search ${mobile}`, await renderedRows(session.page, body.order?.length ?? 0), body.order?.length ?? 0))
  } finally {
    if (start && (await session.currentCity()) !== start) await session.ensureCity(start)
  }
  return [...new Set(problems)]
}

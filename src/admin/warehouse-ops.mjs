/**
 * Warehouse downstream pages: the warehouse's own tabs (Stock Summary, Inward, Outward, Dismantled) and the Master directory pages that feed them
 * (Fleet, Outward client). Pure parsers and judges come first (unit tested); the Playwright readers follow. Everything here is read-only: no
 * button that saves, adds, credits, removes or deletes is pressed (the vehicle row menu is opened only to press View).
 *
 * The QA city may have no data on a page (Kadapa has one inward and no outward, dismantled or vehicles): each check then looks through the other
 * cities in the header selector and says which city and warehouse it used. The city selector is put back afterwards.
 */
import { pollUntil, withReauth } from '../wait.mjs'
import { warehouseFromLink } from './checks.mjs'
import { NotApplicable } from '../not-applicable.mjs'
import { capturePageApi, captureLastApi, judgeRowsAgainstApi } from './pageapi.mjs'

// ---------- pure parsers ----------

/** A displayed number or amount ("₹ 3,94,081.24", "+ ₹ 70,103.00", "7.00 kg", "- ₹ 5") as a number; NaN when there is none. */
export function parseNum(text) {
  const s = String(text ?? '')
  const m = /(\d[\d,]*(?:\.\d+)?)/.exec(s)
  if (!m) return NaN
  const n = Number(m[1].replace(/,/g, ''))
  return /^\s*-/.test(s) ? -n : n
}

/** "16.00 kg15 piece" -> {kg: 16, piece: 15}. */
export function parseQuantities(text) {
  const out = { kg: 0, piece: 0 }
  for (const m of String(text ?? '').matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(kg|piece)/gi)) out[m[2].toLowerCase()] += Number(m[1].replace(/,/g, ''))
  return out
}

/** "06-11-2026, 11:39 AM" -> milliseconds, or null when the text is not in the admin's list format. */
export function parseListDate(text) {
  const m = /^(\d{2})-(\d{2})-(\d{4}),\s*(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(String(text ?? '').trim())
  if (!m) return null
  let h = Number(m[4]) % 12
  if (m[6].toUpperCase() === 'PM') h += 12
  return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), h, Number(m[5]))
}

/** The Fleet overview text -> [{name, total, operational, maintenance, retired}]. */
export function parseFleetOverview(text) {
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  const out = []
  for (let i = 0; i < lines.length; i++) {
    const m = /^Total Vehicles:\s*(\d+)/i.exec(lines[i])
    if (!m) continue
    const card = { name: lines[i - 1] ?? '', total: Number(m[1]), operational: NaN, maintenance: NaN, retired: NaN }
    for (let j = i + 1; j < lines.length && !/^Total Vehicles:/i.test(lines[j + 1] ?? ''); j++) {
      const key = lines[j].toLowerCase()
      if (key in card && /^\d+$/.test(lines[j + 1] ?? '')) card[key] = Number(lines[j + 1])
      if (key === 'retired') break
    }
    out.push(card)
  }
  return out
}

/** The vehicle detail page's text -> {reg, status, executive, phone, ownership, warehouse, vendor}. */
export function parseVehicleDetail(text) {
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  const back = lines.indexOf('Back')
  const after = (label) => {
    const i = lines.findIndex((l) => l.toUpperCase() === label)
    const v = i >= 0 ? (lines[i + 1] ?? '') : ''
    return /^[A-Z][A-Z /&*]+$/.test(v) ? '' : v // an empty field is followed directly by the next ALL-CAPS label
  }
  // an unassigned vehicle reads "Assigned Executive: N/A • Phone: N/A"
  const assigned = lines.find((l) => /^Assigned Executive:/i.test(l)) ?? ''
  const blank = (v) => (/^n\/?a$/i.test(String(v ?? '').trim()) ? '' : String(v ?? '').trim())
  const [who, phone] = assigned.replace(/^Assigned Executive:\s*/i, '').split('•').map((x) => x.replace(/^\s*Phone:\s*/i, ''))
  const am = [null, blank(who), blank(phone)]
  return {
    reg: lines[back + 1] ?? '',
    status: lines[back + 2] ?? '',
    executive: am[1],
    phone: am[2],
    ownership: after('OWNERSHIP'),
    warehouse: after('WAREHOUSE'),
    vendor: blank(after('VENDOR'))
  }
}

/** The outward client detail page's text -> {name, mobile, company, type, balanceSheet, totalBalance}. */
export function parseClientDetail(text) {
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  const next = (label) => {
    const i = lines.findIndex((l) => l.toLowerCase() === label.toLowerCase())
    return i >= 0 ? (lines[i + 1] ?? '') : ''
  }
  return { name: next('Name'), mobile: next('Mobile'), company: next('Company Name'), type: next('Type'), balanceSheet: parseNum(next('Balance Sheet:')), totalBalance: parseNum(next('Total Balance:')) }
}

// ---------- pure judges (return problem lists; empty = fine) ----------

const near = (a, b, tol) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol
const money = (n) => `₹${n.toFixed(2)}`
/** price x quantity should give the amount; both are shown rounded to 2 places, so allow for that. */
const productOk = (price, qty, amount) => near(price * qty, amount, 0.005 * Math.abs(qty) + 0.02)

/** The Stock Summary: each category's in-house = inward - outward, the total is the sum of the categories, and each category's products add up. */
export function judgeStockSummary({ total, categories }) {
  const problems = []
  if (!categories?.length) return ['The stock summary lists no categories']
  if (!near(categories.reduce((a, c) => a + c.total, 0), total, 0.05 + 0.01 * categories.length)) {
    problems.push(`Total stock summary ${money(total)} differs from the sum of its categories ${money(categories.reduce((a, c) => a + c.total, 0))}`)
  }
  for (const c of categories) {
    if (!near(c.inHouse, c.inward - c.outward, 0.02)) problems.push(`${c.name}: in-house ${c.inHouse} is not inward ${c.inward} minus outward ${c.outward}`)
    const products = c.products ?? []
    if (!products.length) continue
    const n = products.length
    if (!near(products.reduce((a, p) => a + p.inHouse, 0), c.inHouse, 0.02 * n)) problems.push(`${c.name}: its products' in-house quantities do not add up to ${c.inHouse}`)
    if (!near(products.reduce((a, p) => a + p.total, 0), c.total, 0.05 * n + 0.05)) problems.push(`${c.name}: its products' amounts do not add up to ${money(c.total)}`)
    for (const p of products) if (!productOk(p.price, p.inHouse, p.total)) problems.push(`${c.name} / ${p.name}: price ${p.price} x in-house ${p.inHouse} is not ${money(p.total)}`)
  }
  return problems
}

/** Inward list rows: a known type, a readable date, newest first. */
export function judgeInwardList(rows, types = ['User', 'Manager']) {
  const problems = []
  let last = Infinity
  for (const r of rows) {
    if (!types.includes(r.type)) problems.push(`Inward row ${r.date}: type "${r.type}" is not one of ${types.join(', ')}`)
    const at = parseListDate(r.date)
    if (at === null) problems.push(`Inward row has an unreadable date "${r.date}"`)
    else {
      if (at > last) problems.push(`Inward rows are not newest first (${r.date} comes after an older row)`)
      last = at
    }
  }
  return problems
}

/**
 * One inward row against its details page. Observed rule: the list amount is the price times the loaded quantity, the list quantity is the sum of
 * the Quantity column (a User pickup can load less than it declared, so the details total can be higher than the list amount).
 */
export function judgeInwardRow(row, detail) {
  const problems = []
  const label = `Inward ${row.date}`
  if (!detail.rows.length) return [`${label}: the details page lists no materials`]
  for (const m of detail.rows) {
    const q = m.qty.kg + m.qty.piece
    if (!productOk(m.price, q, m.amount)) problems.push(`${label}: ${m.name} price ${m.price} x quantity ${q} is not ${money(m.amount)}`)
  }
  if (!near(detail.rows.reduce((a, m) => a + m.amount, 0), detail.total, 1)) problems.push(`${label}: details total ${money(detail.total)} differs from its materials ${money(detail.rows.reduce((a, m) => a + m.amount, 0))}`)
  const loaded = detail.rows.reduce((a, m) => a + m.price * (m.loaded.kg + m.loaded.piece), 0)
  if (!near(row.amount, loaded, 1 + 0.001 * loaded)) problems.push(`${label}: list amount ${money(row.amount)} is not price x loaded quantity ${money(loaded)}`)
  for (const unit of ['kg', 'piece']) {
    const sum = detail.rows.reduce((a, m) => a + m.qty[unit], 0)
    if (!near(row.qty[unit], sum, 0.02 + 0.001 * sum)) problems.push(`${label}: list quantity ${row.qty[unit]} ${unit} differs from the details ${sum} ${unit}`)
  }
  return problems
}

/** One outward row (individual or bulked) against its details page. */
export function judgeOutwardRow(row, detail) {
  const problems = []
  const label = `Outward ${row.date} (${row.vendor})`
  if (!detail.rows.length) return [`${label}: the list says ${row.products} product(s) and ${money(row.amount)}, but the details page lists no materials (total ${money(detail.total)})`]
  if (row.products !== detail.rows.length) problems.push(`${label}: list says ${row.products} product(s), details list ${detail.rows.length}`)
  for (const m of detail.rows) if (!productOk(m.price, m.qty, m.amount)) problems.push(`${label}: ${m.name} price ${m.price} x quantity ${m.qty} is not ${money(m.amount)}`)
  const sum = detail.rows.reduce((a, m) => a + m.amount, 0)
  // totals are rounded to the rupee: 24.96 + 54.98 is shown as 80
  if (!near(sum, detail.total, 1)) problems.push(`${label}: details total ${money(detail.total)} differs from its materials ${money(sum)}`)
  if (!near(row.amount, detail.total, 1)) problems.push(`${label}: list amount ${money(row.amount)} differs from the details total ${money(detail.total)}`)
  if (row.pending.kind === 'amount' && !near(row.pending.value, detail.pending, 0.01)) problems.push(`${label}: list pending ${money(row.pending.value)} differs from details pending ${money(detail.pending)}`)
  if (row.pending.kind === 'paid' && !near(0, detail.pending, 0.01)) problems.push(`${label}: list says "${row.pending.text}" but the details show pending ${money(detail.pending)}`)
  return problems
}

/** The pending cell of an outward row: an amount still owed, or a "Paid ..." word. */
export function parsePending(text) {
  const t = String(text ?? '').trim()
  return /₹|\d/.test(t) ? { kind: 'amount', value: parseNum(t), text: t } : { kind: /paid/i.test(t) ? 'paid' : 'other', text: t }
}

/** Dismantled list rows and the products popup of each opened one. */
export function judgeDismantled(rows, popups = {}) {
  const problems = []
  let last = Infinity
  for (const r of rows) {
    if (!r.name) problems.push('A dismantled row has no name')
    if (!(r.qty > 0)) problems.push(`Dismantled ${r.name} ${r.date}: quantity "${r.qty}" is not above zero`)
    if (!['kg', 'piece'].includes(r.unit)) problems.push(`Dismantled ${r.name} ${r.date}: unit "${r.unit}" is not kg or piece`)
    const at = parseListDate(r.date)
    if (at === null) problems.push(`Dismantled ${r.name} has an unreadable date "${r.date}"`)
    else {
      if (at > last) problems.push(`Dismantled rows are not newest first (${r.date})`)
      last = at
    }
  }
  for (const [key, products] of Object.entries(popups)) {
    if (!products.length) problems.push(`Dismantled ${key}: the products popup lists nothing`)
    for (const p of products) if (!(p.qty > 0) || !['kg', 'piece'].includes(p.unit)) problems.push(`Dismantled ${key}: product "${p.name}" has quantity "${p.qty}" ${p.unit}`)
  }
  return problems
}

const VEHICLE_STATUS = { operational: 'operational', 'in maintenance': 'maintenance', maintenance: 'maintenance', retired: 'retired' }
/** A status as the list or detail shows it ("In Maintenance") -> the overview's word, or null. */
export const vehicleStatusKey = (s) => VEHICLE_STATUS[String(s ?? '').trim().toLowerCase()] ?? null

/** The Fleet overview against the vehicle list: counts per warehouse and status, no duplicate registration numbers. */
export function judgeFleet(overview, vehicles) {
  const problems = []
  if (!overview.length) problems.push('The Fleet overview shows no warehouses')
  for (const c of overview) {
    if (c.total !== c.operational + c.maintenance + c.retired) problems.push(`Overview ${c.name}: total ${c.total} is not operational ${c.operational} + maintenance ${c.maintenance} + retired ${c.retired}`)
  }
  const sum = overview.reduce((a, c) => a + c.total, 0)
  if (sum !== vehicles.length) problems.push(`Overview totals add up to ${sum} vehicle(s) but the Vehicle list has ${vehicles.length}`)
  const seen = new Set()
  for (const v of vehicles) {
    if (seen.has(v.reg)) problems.push(`Vehicle ${v.reg} is listed more than once`)
    seen.add(v.reg)
    if (!vehicleStatusKey(v.status)) problems.push(`Vehicle ${v.reg} has an unknown status "${v.status}"`)
  }
  for (const c of overview) {
    const mine = vehicles.filter((v) => v.warehouse === c.name)
    if (mine.length !== c.total) problems.push(`${c.name}: overview says ${c.total} vehicle(s), the Vehicle list has ${mine.length}`)
    for (const key of ['operational', 'maintenance', 'retired']) {
      const n = mine.filter((v) => vehicleStatusKey(v.status) === key).length
      if (n !== c[key]) problems.push(`${c.name}: overview says ${c[key]} ${key}, the Vehicle list has ${n}`)
    }
  }
  return problems
}

/** After filtering the Vehicle list by a status: only that status, and as many rows as the overview counts. */
export function judgeStatusFilter(statusKey, rows, expected) {
  const problems = []
  const wrong = rows.filter((v) => vehicleStatusKey(v.status) !== statusKey)
  if (wrong.length) problems.push(`The ${statusKey} filter still shows ${wrong.length} vehicle(s) of another status (e.g. ${wrong[0].reg}: ${wrong[0].status})`)
  if (rows.length !== expected) problems.push(`The ${statusKey} filter shows ${rows.length} vehicle(s) but the overview counts ${expected}`)
  return problems
}

const noVendor = (v) => (/^n\/?a$/i.test(String(v ?? '').trim()) ? '' : String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''))
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
/** A vehicle's list row against its detail page. */
export function judgeVehicleDetail(row, detail) {
  const problems = []
  const label = `Vehicle ${row.reg}`
  if (norm(detail.reg) !== norm(row.reg)) problems.push(`${label}: the detail page is titled "${detail.reg}"`)
  if (vehicleStatusKey(detail.status) !== vehicleStatusKey(row.status)) problems.push(`${label}: list status "${row.status}", detail status "${detail.status}"`)
  if (norm(detail.ownership) !== norm(row.ownership)) problems.push(`${label}: list ownership "${row.ownership}", detail "${detail.ownership}"`)
  if (norm(detail.warehouse) !== norm(row.warehouse)) problems.push(`${label}: list warehouse "${row.warehouse}", detail "${detail.warehouse}"`)
  // a vehicle with no vendor shows N/A in the list and nothing in the detail
  if (noVendor(detail.vendor) !== noVendor(row.vendor)) problems.push(`${label}: list vendor "${row.vendor}", detail "${detail.vendor}"`)
  const assigned = !/unassigned/i.test(row.executive) && row.executive.trim() !== ''
  if (assigned) {
    if (!norm(detail.executive) || !norm(row.executive).includes(norm(detail.executive))) problems.push(`${label}: list executive "${row.executive}", detail "${detail.executive}"`)
    if (detail.phone && !row.executive.includes(detail.phone)) problems.push(`${label}: list executive "${row.executive}", detail phone ${detail.phone}`)
  } else if (detail.executive || detail.phone) problems.push(`${label}: list says unassigned, detail shows executive "${detail.executive ?? ''}" ${detail.phone ?? ''}`.trimEnd())
  return problems
}

/** An outward client's list row against its detail page and balance sheet (Advance adds, Consumption subtracts). */
export function judgeClient(row, detail, ledger, { complete = true } = {}) {
  const problems = []
  const label = `Outward client ${row.name}`
  if (norm(detail.name) !== norm(row.name)) problems.push(`${label}: the detail page names "${detail.name}"`)
  if (detail.mobile !== row.mobile) problems.push(`${label}: list mobile ${row.mobile}, detail ${detail.mobile}`)
  if (norm(detail.type) !== norm(row.type)) problems.push(`${label}: list type "${row.type}", detail "${detail.type}"`)
  if (!near(row.balance, detail.totalBalance, 0.01)) problems.push(`${label}: list balance ${money(row.balance)}, detail total balance ${money(detail.totalBalance)}`)
  if (!near(detail.balanceSheet, detail.totalBalance, 0.01)) problems.push(`${label}: balance sheet ${money(detail.balanceSheet)} differs from total balance ${money(detail.totalBalance)}`)
  const known = ledger.every((l) => ['advance', 'consumption'].includes(l.type.toLowerCase()))
  if (complete && known && ledger.length) {
    const sum = ledger.reduce((a, l) => a + (l.type.toLowerCase() === 'advance' ? l.amount : -l.amount), 0)
    if (!near(sum, detail.totalBalance, 0.02 * ledger.length)) problems.push(`${label}: advances minus consumption is ${money(sum)} but the total balance is ${money(detail.totalBalance)}`)
  }
  return problems
}

// ---------- Playwright readers ----------

/** The first visible top-level table of the page's main area as {headers, rows:[{cells, href, expandable}]}. Runs in the browser. */
// ---------- screen against the API the page loaded ----------

// list dates are IST wall-clock minutes ("06-11-2026, 11:39 AM"); the API gives UTC ISO times
const istMinute = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? Math.floor((t + 19800000) / 60000) * 60000 : NaN }
const listDate = (text) => parseListDate(text) ?? NaN
const vehicleStatus = (v) => VEHICLE_STATUS[String(v ?? '').trim().toLowerCase()] ?? String(v ?? '')

export const API_FIELDS = {
  stock: { name: [(c) => c.name, (a) => a.category_name], 'in-house': [(c) => c.inHouse, (a) => a.inhouse], inward: [(c) => c.inward, (a) => a.inward], outward: [(c) => c.outward, (a) => a.outward], total: [(c) => c.total, (a) => a.total_amount] },
  inward: { date: [(r) => listDate(r.date), (a) => istMinute(a.date)], type: [(r) => r.type, (a) => a.type], amount: [(r) => r.amount, (a) => a.amount], 'order count': [(r) => r.orders, (a) => a.order_count], kg: [(r) => r.qty.kg, (a) => a.kg_quantity], piece: [(r) => r.qty.piece, (a) => a.piece_quantity] },
  outward: { date: [(r) => listDate(r.date), (a) => istMinute(a.outwarddate)], vendor: [(r) => r.vendor, (a) => a.oc_name], type: [(r) => r.type, (a) => a.outwardtype], amount: [(r) => r.amount, (a) => a.amount], 'products count': [(r) => r.products, (a) => a.product_count], pending: [(r) => (r.pending.kind === 'amount' ? r.pending.value : 0), (a) => a.pending_amount] },
  dismantled: { name: [(r) => r.name, (a) => a.name], date: [(r) => listDate(r.date), (a) => istMinute(a.created_on)], quantity: [(r) => r.qty, (a) => a.quantity], unit: [(r) => r.unit, (a) => a.unit] },
  vehicle: { 'reg. number': [(v) => v.reg, (a) => a.registrationNumber], ownership: [(v) => v.ownership, (a) => a.ownership], status: [(v) => vehicleStatus(v.status), (a) => vehicleStatus(a.status)], warehouse: [(v) => v.warehouse, (a) => a.warehouse?.area_name] },
  overview: { name: [(c) => c.name, (a) => a.area_name], total: [(c) => c.total, (a) => a.vehicleCount], operational: [(c) => c.operational, (a) => a.operationalVehicle], maintenance: [(c) => c.maintenance, (a) => a.maintenanceVehicleCount], retired: [(c) => c.retired, (a) => a.retiredVehicleCount] },
  client: { name: [(r) => r.name, (a) => a.name], mobile: [(r) => r.mobile, (a) => a.mobile], type: [(r) => r.type, (a) => a.type], balance: [(r) => r.balance, (a) => a.balance], company: [(r) => r.company, (a) => a.companyName] }
}

function READ_TABLE() {
  const tables = [...document.querySelectorAll('main table')].filter((t) => t.offsetParent !== null && !t.closest('.ant-table-expanded-row') && t.querySelector('thead th'))
  const t = tables[0]
  if (!t) return null
  const headers = [...t.querySelectorAll('thead th')].map((h) => h.innerText.replace(/\s+/g, ' ').trim())
  const rows = [...t.querySelectorAll('tbody > tr.ant-table-row')]
    .filter((r) => r.closest('table') === t)
    .map((r) => {
      let cells = [...r.querySelectorAll(':scope > td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())
      const expandable = !!r.querySelector('.ant-table-row-expand-icon')
      if (cells.length === headers.length + 1) cells = cells.slice(1)
      return { cells, href: r.querySelector('a[href]')?.getAttribute('href') ?? null, expandable }
    })
  return { headers, rows }
}

/**
 * A table's rows once they settle: the list shows "No data" while it loads, so an empty table counts as empty only after it stayed empty for
 * `quiet` reads one second apart.
 */
async function readTable(page, { quiet = 5, timeoutMs = 40000 } = {}) {
  const started = Date.now()
  let empty = 0
  for (;;) {
    const t = await page.evaluate(READ_TABLE)
    if (t?.rows.length) return t
    empty = t ? empty + 1 : 0
    if (empty >= quiet) return t
    if (Date.now() - started > timeoutMs) throw new Error('A table did not appear on the page')
    await page.waitForTimeout(1000)
  }
}

const asObjects = (t) => t.rows.map((r) => Object.fromEntries(t.headers.map((h, i) => [h, r.cells[i] ?? ''])))

/** Every page of the visible table (clicks the pager's Next until it is disabled). */
async function readAllPages(page, { maxPages = 25 } = {}) {
  const out = []
  let t = await readTable(page)
  for (let i = 0; t && i < maxPages; i++) {
    out.push(...t.rows)
    const next = page.locator('.ant-pagination-next:not(.ant-pagination-disabled)').first()
    if (!(await next.count()) || !(await next.isVisible())) break
    const before = JSON.stringify(t.rows.map((r) => r.cells))
    await next.click()
    await page.waitForTimeout(2500)
    t = await readTable(page)
    if (JSON.stringify(t.rows.map((r) => r.cells)) === before) break
  }
  return { headers: t?.headers ?? [], rows: out }
}

const mainText = (page) => page.evaluate(() => (document.querySelector('main') || document.body).innerText)

/** Warehouses listed in the sidebar for the selected city. */
async function listWarehouses(s) {
  await withReauth(s, () => s.goto('/dashboard'))
  const read = () => s.page.evaluate(() => {
    const b = [...document.querySelectorAll('aside li button')].find((x) => x.innerText.trim() === 'Warehouse')
    if (b && !document.querySelector('a[href*="warhouse-details"]')) b.click()
    return [...document.querySelectorAll('a[href*="warhouse-details"]')].map((a) => ({ text: a.innerText, href: a.getAttribute('href') }))
  })
  try {
    return await pollUntil(async () => {
      const list = (await read()).map(warehouseFromLink).filter(Boolean)
      return list.length ? list : null
    }, { timeoutMs: 12000, intervalMs: 500, what: 'a warehouse in the sidebar' })
  } catch {
    return [] // a city without a warehouse shows none
  }
}

/**
 * Runs `probe(city)` in the QA city first and then in the other cities of the selector until it returns something other than null.
 * Returns {city, value} or null; the selector goes back to the QA city.
 */
async function inSomeCity(s, home, probe) {
  await withReauth(s, () => s.goto('/dashboard'))
  const options = await s.cityOptions().catch(() => [home])
  const order = [...(home ? [home] : []), ...options.filter((c) => c && c !== home)]
  try {
    for (const city of order) {
      await s.ensureCity(city)
      const value = await probe(city)
      if (value !== null && value !== undefined) return { city, value }
    }
    return null
  } finally {
    // leave the other city's warehouse page first: that page pulls the selector back to its own city
    await s.goto('/dashboard').catch(() => {})
    if (home) await s.ensureCity(home).catch(() => {})
  }
}

/** The first warehouse (QA city first) for which `probe(wh, city)` finds data. */
async function inSomeWarehouse(s, home, probe) {
  return inSomeCity(s, home, async (city) => {
    for (const wh of await listWarehouses(s)) {
      const value = await probe(wh, city)
      if (value !== null && value !== undefined) return { wh, value }
    }
    return null
  })
}

async function openWarehouse(s, wh, city) {
  const path = `/warhouse-and-manager/warhouse-details/${wh.id}`
  await withReauth(s, () => s.goto(path))
  await s.ensureCity(city)
  await pollUntil(async () => {
    const text = await mainText(s.page).catch(() => '')
    if (/Total stock summary/i.test(text)) return true
    if (/permission to perform this action/i.test(text)) throw new Error(`The warehouse page for ${wh.name} says "no permission": the selected city does not match`)
    return null
  }, { timeoutMs: 40000, intervalMs: 700, what: `the ${wh.name} page` })
}

const clickText = async (page, text) => {
  await page.locator('main').getByText(text, { exact: true }).first().click()
  await page.waitForTimeout(1500)
}

/** The warehouse page opened on one of its tabs (and sub-tab). */
async function openTab(s, wh, city, tab, sub = null) {
  await openWarehouse(s, wh, city)
  if (tab) await clickText(s.page, tab)
  if (sub) await clickText(s.page, sub)
}

/** Opens the warehouse, clicks `tabs` in turn and returns the body of the list request matching `test` that those clicks load. */
async function openTabApi(s, wh, city, tabs, test) {
  await openWarehouse(s, wh, city)
  const { api } = await capturePageApi(s, { api: test }, async () => { for (const t of tabs) await clickText(s.page, t) }, { timeout: 30000 })
  return api.body
}

const where = (wh, city) => `[${wh.name}, ${city}]`
const noData = (what) => new NotApplicable(`no warehouse in any city of the selector has ${what}, so there is nothing to check`)

/** Reads the Stock Summary with every category expanded: {total, categories:[{name, inHouse, inward, outward, total, products}]}; null when it has no rows. */
async function readStockWithProducts(s, wh, city) {
  const { api } = await capturePageApi(s, { api: (u) => u.includes(`/get-categories-qty/warehouse/${wh.id}`) }, () => openWarehouse(s, wh, city), { timeout: 45000 })
  const total = parseNum(/Total stock summary\s*₹\s*([\d,.]+)/i.exec(await mainText(s.page))?.[1])
  const t = await readTable(s.page)
  if (!t?.rows.length) return null
  await s.page.locator('main button.ant-table-row-expand-icon-collapsed:visible').evaluateAll((bs) => bs.forEach((b) => b.click()))
  await s.page.waitForTimeout(1500)
  const raw = await s.page.evaluate(() => {
    const table = [...document.querySelectorAll('main table')].find((x) => x.offsetParent !== null && !x.closest('.ant-table-expanded-row') && x.querySelector('thead th'))
    const cellsOf = (r) => [...r.querySelectorAll(':scope > td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())
    const out = []
    for (const r of table.querySelector('tbody').children) {
      if (r.classList.contains('ant-table-row')) out.push({ cells: cellsOf(r).slice(1), products: [] })
      else if (r.classList.contains('ant-table-expanded-row') && out.length) {
        out[out.length - 1].products = [...r.querySelectorAll('tbody tr.ant-table-row')].map(cellsOf)
      }
    }
    return out
  })
  // category cells: Sl No, name, in-house, inward, outward, total; product cells: Sl No, name, in-house, inward, outward, price, total amount
  const categories = raw.map((c) => ({
    name: c.cells[1],
    inHouse: parseNum(c.cells[2]), inward: parseNum(c.cells[3]), outward: parseNum(c.cells[4]), total: parseNum(c.cells[5]),
    products: c.products.map((p) => ({ name: p[1], inHouse: parseNum(p[2]), price: parseNum(p[5]), total: parseNum(p[6]) }))
  }))
  return { total, categories, api: api.body }
}

/** Stock Summary of the first warehouse with stock: totals, in-house = inward - outward, and each category's products add up. */
export async function checkWarehouseStock(s, { city }) {
  const hit = await inSomeWarehouse(s, city, (wh, c) => readStockWithProducts(s, wh, c))
  if (!hit) throw noData('stock rows')
  const { wh, value } = hit.value
  const problems = [...judgeStockSummary(value), ...judgeRowsAgainstApi(value.categories, value.api?.result ?? [], API_FIELDS.stock, 'Stock summary')]
  if (!near(value.total, Number(value.api?.totalStock), 0.01)) problems.push(`Stock summary: the header total is ${value.total}, the API gives ${value.api?.totalStock}`)
  return problems.map((p) => `${where(wh, hit.city)} ${p}`)
}

const inwardRow = (o) => ({ date: o['Date & time'], type: o.Type, amount: parseNum(o.Amount), orders: parseNum(o['Order count']), qty: parseQuantities(o.Quantity) })

/** A details page (inward or outward) as {rows (by header), total, pending}; polls until the materials table settles. */
async function readMaterialDetail(page, kind) {
  const started = Date.now()
  let empty = 0
  for (;;) {
    const got = await page.evaluate(() => {
      const t = [...document.querySelectorAll('main table')].find((x) => x.offsetParent !== null && [...x.querySelectorAll('thead th')].some((h) => /^Material$/i.test(h.innerText.trim())))
      if (!t) return null
      const headers = [...t.querySelectorAll('thead th')].map((h) => h.innerText.replace(/\s+/g, ' ').trim())
      const rows = [...t.querySelectorAll('tbody tr.ant-table-row')].map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))
      return { headers, rows, text: document.querySelector('main').innerText }
    })
    const done = got?.rows.length || (got && ++empty >= 4)
    if (done) {
      const col = (r, h) => r[got.headers.indexOf(h)] ?? ''
      const rows = got.rows.map((r) => kind === 'inward'
        ? { name: col(r, 'Material'), price: parseNum(col(r, 'Price')), qty: parseQuantities(col(r, 'Quantity')), loaded: parseQuantities(col(r, 'Loaded Quantity')), amount: parseNum(col(r, 'Amount')) }
        : { name: col(r, 'Material'), price: parseNum(col(r, 'Price')), qty: parseNum(col(r, 'Quantity')), amount: parseNum(col(r, 'Amount')) })
      const total = parseNum(new RegExp(`Total ${kind} amount\\s*:\\s*([^\\n/]*)`, 'i').exec(got.text)?.[1])
      const pending = parseNum(/Pending amount\s*:\s*([^\n]*)/i.exec(got.text)?.[1])
      return { rows, total, pending }
    }
    if (Date.now() - started > 40000) throw new Error('The details page did not show its materials table')
    await page.waitForTimeout(1000)
  }
}

/** Clicks View on the visible row containing `date` (a link to material-details) and waits for the details page. */
async function openRowDetails(page, date) {
  const row = page.locator('main tbody tr.ant-table-row:visible').filter({ hasText: date }).first()
  await row.locator('a[href*="material-details"]').first().click()
  await page.waitForURL(/material-details/, { timeout: 30000 })
}

/** A filter dropdown (the first visible select of the page) set to `option`. */
async function pickFilter(page, option) {
  await page.locator('main .ant-select:visible').first().click()
  await page.waitForTimeout(500)
  await page.locator(`.ant-select-item-option[title="${option}"]`).first().click()
  await page.waitForTimeout(3500)
}

/** Inward tab: rows well formed, the Type filter narrows, and up to three rows agree with their details pages. */
export async function checkWarehouseInward(s, { city, sample = 3 }) {
  const hit = await inSomeWarehouse(s, city, async (wh, c) => {
    const api = await openTabApi(s, wh, c, ['Inward'], (u) => u.includes(`/inward/${wh.id}?`))
    const t = await readTable(s.page)
    return t?.rows.length ? { t, api } : null
  })
  if (!hit) throw noData('inward rows')
  const { wh, value: { t, api } } = hit.value
  const tag = where(wh, hit.city)
  const rows = asObjects(t).map(inwardRow)
  const problems = [...judgeInwardList(rows), ...judgeRowsAgainstApi(rows, api?.inward ?? [], API_FIELDS.inward, 'Inward')]
  for (const type of [...new Set(rows.map((r) => r.type))].filter((x) => ['User', 'Manager'].includes(x))) {
    await openTab(s, wh, hit.city, 'Inward')
    await pickFilter(s.page, type)
    const filtered = await readTable(s.page)
    const got = asObjects(filtered ?? { headers: [], rows: [] }).map(inwardRow)
    if (!got.length) problems.push(`Type filter "${type}" shows no rows although the unfiltered list has ${type} rows`)
    else if (got.some((r) => r.type !== type)) problems.push(`Type filter "${type}" still shows ${got.find((r) => r.type !== type).type} rows`)
  }
  // one row per type first, then the newest rows
  const picks = [...new Map(rows.map((r) => [r.type, r])).values(), ...rows].filter((r, i, all) => all.indexOf(r) === i).slice(0, sample)
  for (const row of picks) {
    await openTab(s, wh, hit.city, 'Inward')
    await openRowDetails(s.page, row.date)
    problems.push(...judgeInwardRow(row, await readMaterialDetail(s.page, 'inward')))
  }
  return problems.map((p) => `${tag} ${p}`)
}

const outwardRow = (o) => ({ date: o['Date & time'], vendor: o['Vendor name'], type: o.Type, amount: parseNum(o.Amount), products: parseNum(o['Products count']), pending: parsePending(o['Pending amount']) })

/** Outward tab (Individual and Bulked): vendor search narrows, and up to two rows per sub-tab agree with their details pages. */
export async function checkWarehouseOutward(s, { city, sample = 2 }) {
  const hit = await inSomeWarehouse(s, city, async (wh, c) => {
    const found = {}
    for (const sub of ['Individual', 'Bulked']) {
      const api = await openTabApi(s, wh, c, ['Outward', sub], (u) => u.includes(`/outward-list/warehouse_id/${wh.id}`) && u.includes(`filter=${sub.toLowerCase()}`))
      const t = await readTable(s.page)
      if (t?.rows.length) found[sub] = { t, api }
    }
    return Object.keys(found).length ? found : null
  })
  if (!hit) throw noData('outward rows')
  const { wh, value: found } = hit.value
  const tag = where(wh, hit.city)
  const problems = []
  for (const [sub, { t, api }] of Object.entries(found)) {
    const rows = asObjects(t).map(outwardRow)
    problems.push(...judgeRowsAgainstApi(rows, api?.data ?? [], API_FIELDS.outward, `Outward ${sub}`))
    const term = (rows[0].vendor.match(/[A-Za-z]{3,}/) ?? [])[0]
    if (term) {
      await openTab(s, wh, hit.city, 'Outward', sub)
      const box = s.page.locator('main input[placeholder*="vendor" i]:visible').first()
      await box.fill(term)
      await box.press('Enter')
      await s.page.waitForTimeout(3500)
      const got = asObjects((await readTable(s.page)) ?? { headers: [], rows: [] }).map(outwardRow)
      if (!got.length) problems.push(`${sub}: searching the vendor "${term}" finds nothing although a ${sub} row has that vendor`)
      else if (got.some((r) => !r.vendor.toLowerCase().includes(term.toLowerCase()))) problems.push(`${sub}: searching the vendor "${term}" still shows ${got.find((r) => !r.vendor.toLowerCase().includes(term.toLowerCase())).vendor}`)
    }
    for (const row of rows.slice(0, sample)) {
      await openTab(s, wh, hit.city, 'Outward', sub)
      await openRowDetails(s.page, row.date)
      problems.push(...judgeOutwardRow(row, await readMaterialDetail(s.page, 'outward')).map((p) => `${sub}: ${p}`))
    }
  }
  return problems.map((p) => `${tag} ${p}`)
}

const dismantledRow = (o) => ({ name: o.Name, date: o['Date & time'], qty: parseNum(o.Quantity), unit: String(o.Unit).toLowerCase() })

/** Dismantled tab: rows well formed, and the products popup of up to three rows lists what was dismantled into. */
export async function checkWarehouseDismantled(s, { city, sample = 3 }) {
  const hit = await inSomeWarehouse(s, city, async (wh, c) => {
    const api = await openTabApi(s, wh, c, ['Dismantled'], (u) => u.includes(`/dismantle/${wh.id}?`))
    const t = await readTable(s.page)
    return t?.rows.length ? { t, api } : null
  })
  if (!hit) throw noData('dismantled rows')
  const { wh, value: { t, api } } = hit.value
  const rows = asObjects(t).map(dismantledRow)
  const listed = judgeRowsAgainstApi(rows, api?.data ?? [], API_FIELDS.dismantled, 'Dismantled')
  const popups = {}
  for (const row of rows.slice(0, sample)) {
    await openTab(s, wh, hit.city, 'Dismantled')
    await s.page.locator('main tbody tr.ant-table-row:visible').filter({ hasText: row.date }).first().getByText('View', { exact: true }).click()
    const modal = s.page.locator('.ant-modal-content:visible').first()
    await modal.waitFor({ timeout: 15000 })
    await s.page.waitForTimeout(1500)
    const cells = await modal.evaluate((m) => [...m.querySelectorAll('tbody tr.ant-table-row')].map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())))
    popups[`${row.name} ${row.date}`] = cells.map((c) => ({ name: c[1], qty: parseNum(c[2]), unit: String(c[3]).toLowerCase() }))
    await s.page.keyboard.press('Escape')
  }
  return [...listed, ...judgeDismantled(rows, popups)].map((p) => `${where(wh, hit.city)} ${p}`)
}

const vehicleRow = (o) => ({ reg: o['Reg. Number'], ownership: o.Ownership, vendor: o['Vendor Name'], status: o.Status, warehouse: o.Warehouse, executive: o['Assigned Executive'] })

async function openFleetTab(s, city, tab) {
  await withReauth(s, () => s.goto('/master-directory/fleet'))
  await s.ensureCity(city)
  await s.page.locator('main').getByText('Overview', { exact: true }).first().waitFor({ timeout: 30000 })
  if (tab !== 'Overview') await clickText(s.page, tab)
  else await s.page.waitForTimeout(2500)
}

/** Fleet: overview counts against the Vehicle list, the Status filter, and up to four vehicles (varied status/ownership) against their detail pages. */
export async function checkFleet(s, { city, sample = 4 }) {
  const hit = await inSomeCity(s, city, async (c) => {
    const api = await captureLastApi(s, (u) => /\/vehicle\?/.test(u), () => openFleetTab(s, c, 'Vehicle'))
    const all = await readAllPages(s.page)
    return all.rows.length ? { all, api } : null
  })
  if (!hit) throw noData('vehicles')
  const tag = `[${hit.city}]`
  const vehicles = asObjects(hit.value.all).map(vehicleRow)
  const apiVehicles = (await hit.value.api?.refetch({ params: { page: 1, limit: 1000 } }))?.data ?? []
  const chart = await captureLastApi(s, (u) => u.includes('/vehicle-overview/chart'), () => openFleetTab(s, hit.city, 'Overview'))
  const overview = parseFleetOverview(await mainText(s.page))
  const problems = [...judgeFleet(overview, vehicles), ...judgeRowsAgainstApi(vehicles, apiVehicles, API_FIELDS.vehicle, 'Vehicle list'), ...judgeRowsAgainstApi(overview, chart?.body ?? [], API_FIELDS.overview, 'Fleet overview')]
  // the Status filter narrows the list to what the overview counts
  for (const key of ['operational', 'maintenance', 'retired']) {
    const expected = overview.reduce((a, c) => a + (c[key] || 0), 0)
    if (expected === 0 || expected === vehicles.length) continue
    await openFleetTab(s, hit.city, 'Vehicle')
    await pickFilter(s.page, key[0].toUpperCase() + key.slice(1))
    const filtered = await readAllPages(s.page)
    problems.push(...judgeStatusFilter(key, asObjects(filtered).map(vehicleRow), expected))
    break // one narrowing filter is enough; the others cost a page load each
  }
  const seen = new Set()
  const picks = vehicles.filter((v) => {
    const k = `${v.status}|${v.ownership}|${/unassigned/i.test(v.executive)}`
    return seen.has(k) ? false : (seen.add(k), true)
  }).slice(0, sample)
  for (const row of picks) {
    await openFleetTab(s, hit.city, 'Vehicle')
    const tr = s.page.locator('main tbody tr.ant-table-row:visible').filter({ hasText: row.reg }).first()
    if (!(await tr.count())) continue // the vehicle is on page 2: the first page's vehicles are enough
    await tr.locator('button.ant-dropdown-trigger').click()
    await s.page.locator('.ant-dropdown-menu-item').filter({ hasText: /^View$/ }).click() // View only: the menu also has Edit and Remove Executive
    await s.page.waitForURL(/fleet\/vehicle\//, { timeout: 30000 })
    await pollUntil(async () => (/Core Vehicle Details/i.test(await mainText(s.page)) ? true : null), { timeoutMs: 30000, intervalMs: 700, what: 'the vehicle detail page' })
    problems.push(...judgeVehicleDetail(row, parseVehicleDetail(await mainText(s.page))))
  }
  return problems.map((p) => `${tag} ${p}`)
}

const clientRow = (o) => ({ name: o.Name, mobile: o.Mobile, type: o.Type, balance: parseNum(o.Balance), company: o['Company Name'] })

/** Master directory > Outward client: up to three clients (different types) against their detail page and balance sheet. */
export async function checkOutwardClients(s, { city, sample = 3 }) {
  const open = async (c) => {
    await withReauth(s, () => s.goto('/master-directory/outward-client'))
    await s.ensureCity(c)
    return readTable(s.page)
  }
  const hit = await inSomeCity(s, city, async (c) => {
    const api = await captureLastApi(s, (u) => u.includes('/outward-client?'), async () => {
      await withReauth(s, () => s.goto('/master-directory/outward-client'))
      await s.ensureCity(c)
    })
    const t = await readTable(s.page)
    return t?.rows.length ? { t, api: api?.body } : null
  })
  if (!hit) throw noData('outward clients')
  const rows = asObjects(hit.value.t).map(clientRow)
  const seen = new Set()
  const picks = rows.filter((r) => (seen.has(r.type) ? false : (seen.add(r.type), true))).concat(rows).filter((r, i, all) => all.indexOf(r) === i).slice(0, sample)
  const problems = judgeRowsAgainstApi(rows, hit.value.api?.result ?? [], API_FIELDS.client, 'Outward clients')
  for (const row of picks) {
    await open(hit.city)
    const tr = s.page.locator('main tbody tr.ant-table-row:visible').filter({ hasText: row.mobile }).first()
    await tr.getByText('View', { exact: true }).click()
    await s.page.waitForURL(/outward-client\/[0-9a-f-]{36}/, { timeout: 30000 })
    // the labels render before the client is loaded: wait for the name and the balance
    const detail = await pollUntil(async () => {
      const d = parseClientDetail(await mainText(s.page))
      return d.name && d.mobile && Number.isFinite(d.totalBalance) ? d : null
    }, { timeoutMs: 30000, intervalMs: 700, what: 'the client detail page' })
    const sheet = await readAllPages(s.page)
    const idx = (h) => sheet.headers.indexOf(h)
    const ledger = sheet.rows.map((r) => ({ type: r.cells[idx('Type')] ?? '', amount: parseNum(r.cells[idx('Amount')]) }))
    problems.push(...judgeClient(row, detail, ledger))
  }
  return problems.map((p) => `[${hit.city}] ${p}`)
}

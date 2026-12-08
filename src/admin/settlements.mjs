/**
 * Settlements: Pickup expenses, Admin expenses, NGO payments, Referrals and Warehouse expenses. The pages show money totals next to lists;
 * these checks read what the admin API answers for the signed-in admin (the same calls the pages make) and test that the totals equal the
 * listed rows, that date filters narrow the rows without breaking the totals, and that every amount is a valid number. Read-only.
 */
import { NotApplicable } from '../not-applicable.mjs'
import { capturePageApi, readTableRows } from './pageapi.mjs'

const APPROX = 0.01

/** A money value as a number: a number, or text like "₹ 5,73,524.00" (Indian grouping). NaN when it is not a plain amount. */
export function parseAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN
  if (typeof value !== 'string') return NaN
  const text = value.replace(/[₹\s,]/g, '')
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : NaN
}

const close = (a, b) => Math.abs(a - b) <= APPROX
const rupees = (n) => `₹ ${Number(n).toLocaleString('en-IN')}`
const sum = (list) => list.reduce((s, n) => s + n, 0)
const day = (iso) => String(iso ?? '').slice(0, 10)

/** Problems for one amount field: it must be a plain non-negative number. */
function amountProblem(label, value) {
  const n = parseAmount(value)
  if (Number.isNaN(n)) return `${label} "${value}" is not a valid amount`
  if (n < 0) return `${label} ${value} is negative`
  return null
}

/** The date filter's MM-DD-YYYY (what the pages send) for a yyyy-mm-dd day, moved by `plusDays`. */
export function filterDate(isoDay, plusDays = 0) {
  const d = new Date(`${day(isoDay)}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + plusDays)
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}-${d.getUTCFullYear()}`
}

/** Pending and approved totals of pickup expense rows, the way the page header adds them. */
export function expenseTotals(rows) {
  const by = (status) => sum(rows.filter((r) => r.ex_status === status).map((r) => parseAmount(r.amount)).filter(Number.isFinite))
  return { pending: by('pending'), approved: by('approved') }
}

/** Problems in one /pickup-expense answer: amounts are valid and the header totals equal the rows by status. */
export function judgePickupExpenses(body, label = 'Pickup expenses') {
  const rows = Array.isArray(body?.data) ? body.data : []
  const problems = []
  for (const r of rows) {
    const p = amountProblem(`${label}: amount of "${r?.title}"`, r?.amount)
    if (p) problems.push(p)
  }
  if (rows.length < Number(body?.total ?? rows.length)) return problems // not every row was read: a sum would be wrong, not the page
  const t = expenseTotals(rows)
  if (!close(parseAmount(body?.pending), t.pending)) problems.push(`${label}: Pending amount shows ${rupees(body?.pending)} but the pending rows add up to ${rupees(t.pending)}`)
  if (!close(parseAmount(body?.approved), t.approved)) problems.push(`${label}: Approved amount shows ${rupees(body?.approved)} but the approved rows add up to ${rupees(t.approved)}`)
  return problems
}

/**
 * Problems when a date filter was applied: every filtered row is inside [from, to] (yyyy-mm-dd), it is exactly the unfiltered rows inside
 * that range, and the filtered header totals equal the filtered rows. `all` and `filtered` are /pickup-expense answers.
 */
export function judgePickupDateFilter(all, filtered, from, to, label) {
  const problems = []
  const rows = filtered?.data ?? []
  const outside = rows.filter((r) => day(r.expense_date) < from || day(r.expense_date) > to)
  if (outside.length) problems.push(`${label}: ${outside.length} row(s) fall outside the range (for example ${day(outside[0].expense_date)})`)
  const expected = (all?.data ?? []).filter((r) => day(r.expense_date) >= from && day(r.expense_date) <= to)
  if (rows.length !== expected.length) problems.push(`${label}: the filter returned ${rows.length} row(s) but ${expected.length} of the unfiltered rows are in the range`)
  const ids = new Set((all?.data ?? []).map((r) => r.ex_id))
  if (rows.some((r) => !ids.has(r.ex_id))) problems.push(`${label}: the filter returned a row that is not in the unfiltered list`)
  problems.push(...judgePickupExpenses(filtered, label))
  return problems
}

/** Problems in one Admin expenses month: dates inside the month, valid amounts, unique ids, and "Expenses this month" equals the rows. */
export function judgeAdminExpenseMonth(rows, kpi, month, year) {
  const problems = []
  const label = `Admin expenses ${year}-${String(month).padStart(2, '0')}`
  const prefix = `${year}-${String(month).padStart(2, '0')}`
  const seen = new Set()
  for (const r of rows) {
    const p = amountProblem(`${label}: amount of "${r?.ae_title}"`, r?.ae_amount)
    if (p) problems.push(p)
    if (day(r?.ae_expense_date).slice(0, 7) !== prefix) problems.push(`${label}: "${r?.ae_title}" is dated ${day(r?.ae_expense_date)}, outside the month filter`)
    if (seen.has(r?.ae_id)) problems.push(`${label}: "${r?.ae_title}" is listed more than once`)
    seen.add(r?.ae_id)
  }
  const shown = parseAmount(kpi ?? 0)
  const listed = sum(rows.map((r) => parseAmount(r.ae_amount)).filter(Number.isFinite))
  if (!close(shown, listed)) problems.push(`${label}: the total shows ${rupees(shown)} but the ${rows.length} listed row(s) add up to ${rupees(listed)}`)
  return problems
}

/** The "Expenses this month" figure from the Admin expenses page text, or null. */
export function parseExpensesThisMonth(text) {
  const m = /Expenses this month\s*:?\s*(₹\s*[\d,.]+)/i.exec(String(text ?? ''))
  return m ? parseAmount(m[1]) : null
}

/** The "Pending :- ₹ x" figure from the NGO payments page text, or null. */
export function parseNgoPendingHeader(text) {
  const m = /Pending\s*:?-?\s*(₹\s*[\d,.]+)/i.exec(String(text ?? ''))
  return m ? parseAmount(m[1]) : null
}

/**
 * Problems in the NGO payments answer: each row's paid and pending are valid, total = paid + pending, NGO names are unique, the Pending
 * figure equals the sum of the rows, and (when `shown` rows read from the page are given) the page shows the API's numbers.
 */
export function judgeNgoPayments(body, { headerPending = null, shown = [] } = {}) {
  const rows = Array.isArray(body?.data) ? body.data : []
  const problems = []
  const names = new Set()
  for (const r of rows) {
    for (const f of ['paid', 'pending']) {
      const p = amountProblem(`NGO payments: ${f} of "${r?.n_name}"`, r?.[f])
      if (p) problems.push(p)
    }
    if (r?.total !== undefined && !close(parseAmount(r.total), parseAmount(r.paid) + parseAmount(r.pending))) problems.push(`NGO payments: total of "${r?.n_name}" is ${r.total} but paid ${r.paid} plus pending ${r.pending} is ${parseAmount(r.paid) + parseAmount(r.pending)}`)
    if (names.has(r?.n_name)) problems.push(`NGO payments: "${r?.n_name}" is listed more than once`)
    names.add(r?.n_name)
  }
  const pending = sum(rows.map((r) => parseAmount(r.pending)).filter(Number.isFinite))
  if (rows.length >= Number(body?.total ?? rows.length) && !close(parseAmount(body?.Kpi), pending)) problems.push(`NGO payments: the Pending figure is ${rupees(body?.Kpi)} but the listed NGOs' pending amounts add up to ${rupees(pending)}`)
  if (headerPending !== null && !close(headerPending, parseAmount(body?.Kpi))) problems.push(`NGO payments: the page header shows Pending ${rupees(headerPending)} but the API says ${rupees(body?.Kpi)}`)
  const byName = new Map(rows.map((r) => [r.n_name?.trim(), r]))
  for (const [name, paid, pend] of shown) {
    const r = byName.get(name)
    if (!r) problems.push(`NGO payments: the page lists "${name}" but the API does not`)
    else if (!close(parseAmount(paid), parseAmount(r.paid)) || !close(parseAmount(pend), parseAmount(r.pending))) problems.push(`NGO payments: the page shows paid ${paid} / pending ${pend} for "${name}" but the API says ${r.paid} / ${r.pending}`)
  }
  return problems
}

/** Problems across the Requested and Completed referral lists: valid amounts and dates, ids unique within and across lists, totals equal rows. */
export function judgeReferrals({ requested, completed }) {
  const problems = []
  const seen = new Map()
  for (const [name, list] of [['Requested', requested], ['Completed', completed]]) {
    const rows = list?.rows ?? []
    if (list?.total !== undefined && list.total !== null && Number(list.total) !== rows.length) problems.push(`Referrals ${name}: the list says total ${list.total} but ${rows.length} row(s) exist across its pages, so the page cannot offer them all`)
    const ids = new Set()
    for (const r of rows) {
      for (const f of ['amount', 'balance']) {
        const p = amountProblem(`Referrals ${name}: ${f} of ${r?.name ?? r?.id}`, r?.[f])
        if (p) problems.push(p)
      }
      if (Number.isNaN(Date.parse(r?.date))) problems.push(`Referrals ${name}: ${r?.name ?? r?.id} has an invalid date "${r?.date}"`)
      if (!String(r?.status ?? '').trim()) problems.push(`Referrals ${name}: ${r?.name ?? r?.id} has no status`)
      if (ids.has(r?.id)) problems.push(`Referrals ${name}: ${r?.name ?? r?.id} is listed more than once`)
      ids.add(r?.id)
      if (seen.has(r?.id) && seen.get(r?.id) !== name) problems.push(`Referrals: ${r?.name ?? r?.id} is in both Requested and Completed`)
      seen.set(r?.id, name)
    }
  }
  return problems
}

/** Problems with the Warehouse expenses entry: its sidebar link must be a real /settlements/ path and the page must open, with valid amounts. */
export function judgeWarehouseExpenses({ href, text, amounts = [] }) {
  const problems = []
  if (!href) return ['The sidebar has no "Warehouse expenses" link']
  if (!/^\/settlements\/[\w-]+$/.test(href)) problems.push(`The Warehouse expenses link is "${href}", which is not a /settlements/ page path`)
  if (/not been granted access|not found|404/i.test(String(text ?? ''))) problems.push(`Warehouse expenses opens "${String(text).split('\n')[0].trim()}" instead of the list`)
  for (const a of amounts) {
    const p = amountProblem('Warehouse expenses: amount', a)
    if (p) problems.push(p)
  }
  return problems
}

// ---- live readers (Playwright through an admin session) ----

/** Collects the page's own API requests (url and sign-in header) so they can be replayed with other filters. */
function recordRequests(session, urlPart) {
  const seen = []
  session.page.on('request', (r) => {
    if (r.url().includes(urlPart)) seen.push({ url: r.url(), headers: r.allHeaders() })
  })
  return seen
}

async function replay(session, call, url) {
  const res = await session.context.request.get(url, { headers: { authorization: (await call.headers).authorization } })
  if (!res.ok()) throw new Error(`${url.split('?')[0]} answered ${res.status()}`)
  return res.json()
}

const withParams = (url, params) => {
  const u = new URL(url)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  return u.toString()
}

/** The pickup expense list for one city, read the way the page asks for it (all rows). Null when the city cannot be shown. */
async function readCityPickupExpenses(session, cityName) {
  const calls = recordRequests(session, '/pickup-expense?')
  await session.goto('/settlements/list-pickup-expenses')
  await session.ensureCity(cityName)
  await session.page.waitForTimeout(2000)
  const call = calls.at(-1)
  if (!call) return null
  const url = withParams(call.url, { limit: 1000, page: 1 })
  return { call, url, body: await replay(session, call, url) }
}

/**
 * Pickup expenses: header Pending/Approved equal the rows by status, a date filter returns exactly the rows in range with matching totals,
 * a range covering every row changes nothing and a day after the last row is empty. Looks in the configured city first, then the others;
 * NotApplicable when no city has an expense.
 */
export async function checkPickupExpenses(session, { city = null } = {}) {
  const options = await session.cityOptions()
  const order = [city, ...options.filter((c) => c !== city)].filter((c) => c && options.includes(c))
  for (const name of order) {
    const read = await readCityPickupExpenses(session, name)
    if (!read?.body?.data?.length) continue
    const { body, url, call } = read
    const label = `Pickup expenses (${name})`
    const problems = judgePickupExpenses(body, label)
    const dates = body.data.map((r) => day(r.expense_date)).sort()
    const [first, last] = [dates[0], dates.at(-1)]
    const range = async (from, to) => replay(session, call, withParams(url, { startDate: filterDate(from), endDate: filterDate(to) }))
    problems.push(...judgePickupDateFilter(body, await range(first, last), first, last, `${label}, ${first} to ${last}`))
    problems.push(...judgePickupDateFilter(body, await range(last, last), last, last, `${label}, only ${last}`))
    const after = day(new Date(Date.parse(`${last}T00:00:00Z`) + 86400000).toISOString())
    const none = await range(after, after)
    if (none.data?.length) problems.push(`${label}: the day after the last expense (${after}) still returns ${none.data.length} row(s)`)
    if (parseAmount(none.pending) !== 0 || parseAmount(none.approved) !== 0) problems.push(`${label}: the day after the last expense shows totals ${rupees(none.pending)} / ${rupees(none.approved)} instead of 0`)
    return problems
  }
  throw new NotApplicable(`No pickup expenses exist in any city (${options.join(', ')}), so there is nothing to add up`)
}

async function readAdminExpenseMonth(session, call, month, year) {
  const rows = []
  let kpi = 0
  for (let page = 1; page <= 50; page++) {
    const body = await replay(session, call, withParams(call.url, { page, limit: 10, filter: month, year }))
    if (page === 1) kpi = body.Kpi?.[0]?.sum ?? 0
    const fresh = (body.data ?? []).filter((r) => !rows.some((x) => x.ae_id === r.ae_id))
    if (!fresh.length) break
    rows.push(...fresh)
  }
  return { rows, kpi }
}

/**
 * Admin expenses: the page's "Expenses this month" equals its own list, and for the latest months that have expenses (up to two, looking
 * back 24 months) every row is dated in the month filter, amounts are valid and the month total equals the rows. NotApplicable when
 * no expense exists in that time.
 */
export async function checkAdminExpenses(session, { today = new Date() } = {}) {
  const calls = recordRequests(session, '/admin-expense/all')
  await session.goto('/settlements/admin-expenses')
  await session.page.waitForTimeout(2500)
  const call = calls[0]
  if (!call) throw new Error('The Admin expenses page did not ask for its list')
  const problems = []
  const text = await session.page.evaluate(() => document.querySelector('main')?.innerText ?? '')
  const shown = parseExpensesThisMonth(text)
  const currentMonth = today.getUTCMonth() + 1
  const currentYear = today.getUTCFullYear()
  const current = await readAdminExpenseMonth(session, call, currentMonth, currentYear)
  if (shown === null) problems.push('Admin expenses: the "Expenses this month" figure was not found on the page')
  else if (!close(shown, parseAmount(current.kpi ?? 0))) problems.push(`Admin expenses: "Expenses this month" shows ${rupees(shown)} but the API says ${rupees(current.kpi ?? 0)} for ${currentYear}-${currentMonth}`)
  let checked = 0
  for (let back = 0; back < 24 && checked < 2; back++) {
    const d = new Date(Date.UTC(currentYear, currentMonth - 1 - back, 1))
    const month = d.getUTCMonth() + 1
    const year = d.getUTCFullYear()
    const { rows, kpi } = back === 0 ? current : await readAdminExpenseMonth(session, call, month, year)
    if (!rows.length) continue
    checked++
    problems.push(...judgeAdminExpenseMonth(rows, kpi, month, year))
  }
  if (!checked) throw new NotApplicable('No admin expense exists in the last 24 months, so there is nothing to add up')
  return problems
}

/** NGO payments: the Pending figure equals the listed NGOs' pending amounts, each row's total is paid plus pending, and the page shows the API's numbers. */
export async function checkNgoPayments(session) {
  const response = await session.waitForResponse('/ngo/get-payment-ngos', () => session.goto('/settlements/NGO-payments'))
  const body = await response.json()
  if (!body?.data?.length) throw new NotApplicable('The NGO payments list is empty, so there is nothing to add up')
  await session.page.waitForTimeout(1500)
  const { text, shown } = await session.page.evaluate(() => ({
    text: document.querySelector('main')?.innerText ?? '',
    shown: [...document.querySelectorAll('main tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)')]
      .map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.trim()))
      .filter((c) => c.length > 4)
      .map((c) => [c[1], c[2], c[3]])
  }))
  return judgeNgoPayments(body, { headerPending: parseNgoPendingHeader(text), shown })
}

async function readReferralList(session, call, path) {
  const rows = []
  let total
  for (let page = 1; page <= 50; page++) {
    const body = await replay(session, call, withParams(`${new URL(call.url).origin}/user-referral-system/${path}`, { page, limit: 10 }))
    total = body.total
    const fresh = (body.data ?? []).filter((r) => !rows.some((x) => x.id === r.id))
    if (!fresh.length) break
    rows.push(...fresh)
  }
  return { rows, total }
}

/** Referrals: both lists (Requested, Completed) have valid amounts, balances and dates, no repeated ids, and say how many rows they hold. */
export async function checkReferrals(session) {
  const calls = recordRequests(session, '/user-referral-system/get-')
  await session.goto('/settlements/referral-list')
  await session.page.waitForTimeout(2500)
  const call = calls[0]
  if (!call) throw new Error('The Referrals page did not ask for its list')
  const requested = await readReferralList(session, call, 'get-requested-referrals')
  const completed = await readReferralList(session, call, 'get-completed-referrals')
  if (!requested.rows.length && !completed.rows.length) throw new NotApplicable('Both referral lists are empty, so there is nothing to check')
  return judgeReferrals({ requested, completed })
}

/** Warehouse expenses: opens the page through its own sidebar link (so a bad route shows up) and checks the amounts it lists. */
export async function checkWarehouseExpenses(session) {
  await session.goto('/dashboard')
  const href = await session.page.evaluate(() => [...document.querySelectorAll('aside a')].find((a) => /warehouse expenses/i.test(a.innerText))?.getAttribute('href') ?? null)
  if (!href) return judgeWarehouseExpenses({ href: null })
  await session.goto(href)
  await session.page.waitForTimeout(2500)
  const { text, amounts } = await session.page.evaluate(() => ({
    text: document.querySelector('main')?.innerText ?? document.body.innerText,
    amounts: [...document.querySelectorAll('main tbody td')].map((td) => td.innerText.trim()).filter((t) => t.includes('₹'))
  }))
  return judgeWarehouseExpenses({ href, text, amounts })
}

// ---- Pickup expense list row, details API and details page ----

const EXPENSE_STATUS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' }
// pickupExpenseCategory in web-admin src/utils/constant.js (the list's Type column)
const EXPENSE_TYPE = { food: 'Food', travelling: 'Travelling', 'vehicle-expense': 'Vehicle expense', repair: 'Repair', others: 'Others' }
const inr = (n, digits) => parseFloat(n).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
// shortcut: the page formats dates in the browser's zone; testers run in India, so IST. Pass the zone if that changes.
const ddmmyyyy = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' }) : '-')
// HTML collapses runs of whitespace, so "a  b" from the API shows as "a b"
const html = (s) => String(s).replace(/\s+/g, " ").trim()

/** The list's cells for one /pickup-expense row, the way columns.js in cmpPickupExpenses renders them (Sl no. and Actions left out). */
export function expenseListCells(row) {
  return [row.title || '-', ddmmyyyy(row.expense_date), row.executive_name || '-', row.executive_phone || '-',
    `₹ ${row.amount ? inr(row.amount, 0) : '0'}`, EXPENSE_TYPE[row.category] ?? 'N/A', EXPENSE_STATUS[row.ex_status] ?? 'Approved']
}

/** Problems between the visible list rows (cell texts) and the first rows of the API answer the page loaded. Mobiles are compared, never printed. */
export function judgeExpenseTable(cells, rows, label = 'Pickup expenses') {
  const names = ['Title', 'Date', 'Pickup executive Name', 'Pickup executive no.', 'Amount', 'Type', 'Status']
  const problems = []
  cells.forEach((c, i) => {
    const want = rows[i] ? expenseListCells(rows[i]) : null
    if (!want) return problems.push(`${label}: table row ${i + 1} is not in the API answer`)
    want.forEach((w, k) => {
      if (c[k + 1] === html(w)) return
      problems.push(k === 3 ? `${label}: row ${i + 1} (expense ${rows[i].ex_id}) shows a different executive mobile than the API` : `${label}: row ${i + 1} (expense ${rows[i].ex_id}) shows ${names[k]} "${c[k + 1]}", the API gives "${w}"`)
    })
  })
  return problems
}

/** The "Label :- value" pairs of an expense details page; a label with no value takes the next line (the Status tag). */
export function parseExpenseDetail(text) {
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  const out = {}
  lines.forEach((l, i) => {
    const m = l.match(/^(.+?)\s*:-\s*(.*)$/)
    if (m) out[m[1].trim()] = m[2].trim() || (lines[i + 1] ?? '')
  })
  return out
}

/**
 * Problems for one pickup expense: the list row and /pickup-expense/:id agree, the details page shows that answer (MoreDetails.jsx in
 * cmpPickupExpenses) and offers only the buttons its status allows (pending: Reject, Approve; rejected: Approve; approved: none).
 * Mobile and email are compared, never printed.
 */
export function judgeExpenseDetail(row, detail, shown, buttons = []) {
  const id = row.ex_id
  const label = `Pickup expense ${id}`
  const problems = []
  const pairs = [['expenses_id', 'ex_id'], ['expenses_title', 'title'], ['expenses_status', 'ex_status'], ['expenses_category', 'category'],
    ['executive_id', 'executive_id'], ['executive_name', 'executive_name'], ['executive_phone', 'executive_phone']]
  for (const [d, r] of pairs) {
    if (String(detail?.[d] ?? '') === String(row[r] ?? '')) continue
    problems.push(/phone/.test(d) ? `${label}: the details API gives a different executive mobile than the list` : `${label}: the list gives ${r} "${row[r]}", the details API "${detail?.[d]}"`)
  }
  if (!close(parseAmount(detail?.expenses_amount), parseAmount(row.amount))) problems.push(`${label}: the list amount is ${row.amount}, the details API ${detail?.expenses_amount}`)
  const want = {
    'Expense title': detail?.expenses_title || '-',
    Description: detail?.expenses_description || '-',
    Status: EXPENSE_STATUS[detail?.expenses_status] ?? 'Pending',
    Amount: `₹ ${detail?.expenses_amount ? inr(detail.expenses_amount, 2) : '0'}`,
    Name: detail?.executive_name || '-',
    'Mobile number': detail?.executive_phone || '-',
    Email: detail?.executive_email || '-',
    Pincode: detail?.executive_pincode || '-',
    State: detail?.executive_state || '-'
  }
  for (const [k, w] of Object.entries(want)) {
    if (shown[k] === html(w)) continue
    problems.push(/Mobile|Email/.test(k) ? `${label}: the details page shows a different ${k} than its API` : `${label}: the details page shows ${k} "${shown[k] ?? '(missing)'}", its API gives "${w}"`)
  }
  const allowed = { pending: ['Approve', 'Reject'], rejected: ['Approve'] }[detail?.expenses_status] ?? []
  const got = [...new Set(buttons)].sort()
  if (got.join() !== allowed.join()) problems.push(`${label}: status ${detail?.expenses_status} offers ${got.join(', ') || 'no'} buttons, expected ${allowed.join(', ') || 'none'}`)
  return problems
}

/**
 * Pickup expenses list and details: the visible rows equal the page's API answer, and up to `perStatus` expenses of each status open a
 * details page that matches the list row and its own API. Looks in the configured city first, then the others. Read-only: never presses
 * Approve or Reject. NotApplicable when no city has an expense.
 */
export async function checkPickupExpenseDetails(session, { city = null, perStatus = 2 } = {}) {
  const options = await session.cityOptions()
  const order = [city, ...options.filter((c) => c !== city)].filter((c) => c && options.includes(c))
  for (const name of order) {
    const read = await readCityPickupExpenses(session, name)
    const rows = read?.body?.data ?? []
    if (!rows.length) continue
    const problems = judgeExpenseTable(await readTableRows(session, { minCells: 8 }), rows, `Pickup expenses (${name})`)
    const picks = Object.keys(EXPENSE_STATUS).flatMap((st) => rows.filter((r) => r.ex_status === st).slice(0, perStatus))
    for (const row of picks) {
      const path = `/pickup-expenses/view-expenses/${row.ex_id}`
      const { detail } = await capturePageApi(session, { detail: (u) => new URL(u).pathname.endsWith(`/pickup-expense/${row.ex_id}`) }, () => session.goto(path))
      await session.page.waitForFunction(() => /Pincode :-/.test(document.body.innerText) && !document.querySelector('.ant-skeleton'), null, { timeout: 30000 })
      const { text, buttons } = await session.page.evaluate(() => ({
        text: document.body.innerText,
        buttons: [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.innerText.trim()).filter((t) => /^(Approve|Reject)$/.test(t))
      }))
      problems.push(...judgeExpenseDetail(row, detail.body, parseExpenseDetail(text), buttons))
    }
    return problems
  }
  throw new NotApplicable(`No pickup expenses exist in any city (${options.join(', ')}), so there is no details page to open`)
}

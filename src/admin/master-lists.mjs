/** Master directory lists without a module of their own in src/admin: Drives, Festive offers, FAQs, Razorpay ledgers. Each against the API its page loads. Read-only. */
import { NotApplicable } from '../not-applicable.mjs'
import { capturePageApi, captureLastApi, readTableRows, judgeRowsAgainstApi } from './pageapi.mjs'

const clean = (v) => String(v ?? '').trim()

// ---- Drives (/drives?city=..., one city at a time) ----

/** A city's drives: named, start on or before end, in a group that exists and is not deleted, not deleted themselves. */
export function judgeDrives(city, drives) {
  const problems = []
  for (const d of drives) {
    const who = clean(d.name) ? `Drive "${clean(d.name)}" (${city})` : `Drive ${d.id} (${city})`
    if (d.startDate && d.endDate && d.endDate < d.startDate) problems.push(`${who} ends ${d.endDate} before it starts ${d.startDate}`)
    if (!clean(d.name)) problems.push(`${who} has no name`)
    if (!d.area) problems.push(`${who} has no group`)
    if (d.deleted) problems.push(`${who} is deleted but listed`)
    if (d.area?.deleted) problems.push(`${who} belongs to group "${d.area.name}", which is deleted`)
  }
  return problems
}

/** Drives table rows ([Drive Name, Group, Start, End, Status, Actions]) against the API page. */
export function judgeDriveTable(apiDrives, uiRows) {
  const problems = uiRows.length === apiDrives.length ? [] : [`The Drives table shows ${uiRows.length} rows but the API page has ${apiDrives.length}`]
  const byName = new Map(uiRows.map((r) => [r[0], r]))
  for (const d of apiDrives) {
    const row = byName.get(clean(d.name))
    if (!row) problems.push(`Drive "${clean(d.name)}" is in the API page but not in the table`)
    else if (row[1] !== clean(d.area?.name)) problems.push(`Drive "${clean(d.name)}": the table shows group "${row[1]}" but the API has "${clean(d.area?.name)}"`)
  }
  return problems
}

/** Every city's drives (from the cities the admin may see), then the table and one drive's page in the first city that has drives. */
export async function checkDrives(s, { city } = {}) {
  const api = await capturePageApi(s, { drives: (u) => u.includes('/drives?'), me: (u) => u.includes('/admin-auth?') }, () => s.goto('/master-directory/drives'))
  const cities = api.me.body.cities ?? []
  const problems = []
  const withDrives = []
  for (const c of cities) {
    const drives = (await api.drives.refetch({ params: { city: c.id, page: 1, limit: 1000 } })).drives ?? []
    problems.push(...judgeDrives(c.city, drives))
    if (drives.length) withDrives.push(c)
  }
  if (!withDrives.length) throw new NotApplicable('No city has a drive on this environment')
  const pick = withDrives.find((c) => c.city === city) ?? withDrives[0]
  const { drives: page } = await capturePageApi(s, { drives: (u) => u.includes('/drives?') && u.includes(pick.id) }, () => s.ensureCity(pick.city))
  const shown = page.body.drives ?? []
  problems.push(...judgeDriveTable(shown, shown.length ? await readTableRows(s, { minCells: 5 }) : []))
  if (shown[0]) {
    await s.goto(`/master-directory/drives/${shown[0].id}`)
    await s.page.waitForTimeout(4000)
    if (!(await s.page.evaluate(() => document.body.innerText)).includes(clean(shown[0].name))) problems.push(`The page of drive "${clean(shown[0].name)}" does not show its name`)
  }
  return problems
}

// ---- Festive offers (/offers) ----

/** An API time as the Festive offers table prints it: DD-MM-YYYY, hh:mm AM in India time. */
export function istDateTime(iso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return `${p.day}-${p.month}-${p.year}, ${p.hour}:${p.minute} ${p.dayPeriod.toUpperCase()}`
}

const day = (iso) => new Date(iso).toISOString().slice(0, 10)

/**
 * Every offer's status must fit its dates (running not after its end, expired not before it). Active offers (the User App shows them):
 * start before end, order value and cashback above 0, cashback not above the order value, no two overlapping with the same priority.
 */
export function judgeOffers(offers, now = new Date()) {
  const problems = []
  for (const o of offers) {
    const ended = new Date(o.of_to) < now
    if (o.of_status === 'running' && ended) problems.push(`Offer "${o.of_title}" ended ${day(o.of_to)} but its status is still "running"`)
    if (o.of_status === 'expired' && !ended) problems.push(`Offer "${o.of_title}" is "expired" but runs until ${day(o.of_to)}`)
  }
  const active = offers.filter((o) => o.of_active)
  for (const o of active) {
    if (!(new Date(o.of_from) < new Date(o.of_to))) problems.push(`Active offer "${o.of_title}" ends before it starts`)
    if (!(o.of_order_value > 0) || !(o.of_offer_cashback > 0)) problems.push(`Active offer "${o.of_title}" has an order value or cashback of 0 or less`)
    else if (o.of_offer_cashback > o.of_order_value) problems.push(`Active offer "${o.of_title}" gives ₹${o.of_offer_cashback} cashback on a ₹${o.of_order_value} order (more than the order)`)
  }
  active.forEach((a, i) => active.slice(i + 1).forEach((b) => {
    if (a.of_priority === b.of_priority && new Date(a.of_from) < new Date(b.of_to) && new Date(b.of_from) < new Date(a.of_to)) problems.push(`Active offers "${a.of_title}" and "${b.of_title}" overlap in dates with the same priority ${a.of_priority}`)
  }))
  return problems
}

/** Festive offers table rows ([Sl, Title, From, To, Order value, Cashback, Status, Actions]) against the API page, in order. */
export function judgeOfferTable(apiOffers, uiRows) {
  const problems = uiRows.length === apiOffers.length ? [] : [`The Festive offers table shows ${uiRows.length} rows but the API page has ${apiOffers.length}`]
  apiOffers.forEach((o, i) => {
    const row = uiRows[i]
    if (!row) return
    const who = `Offer "${o.of_title}"`
    for (const [col, what, want] of [[1, 'title', clean(o.of_title)], [2, 'from date', istDateTime(o.of_from)], [3, 'to date', istDateTime(o.of_to)], [4, 'order value', `₹${o.of_order_value}`], [5, 'cashback', `₹${o.of_offer_cashback}`]]) {
      if (row[col] !== want) problems.push(`${who}: the table shows ${what} "${row[col]}" but the API has "${want}"`)
    }
    if ((row[6] === 'ON') !== Boolean(o.of_active)) problems.push(`${who}: the table shows ${row[6]} but the API says ${o.of_active ? 'active' : 'inactive'}`)
  })
  return problems
}

/** Every festive offer (one large page) judged, and the first page against the table. */
export async function checkFestiveOffers(s) {
  const { offers } = await capturePageApi(s, { offers: (u) => u.includes('/offers?') }, () => s.goto('/master-directory/festive-offers'))
  const all = (await offers.refetch({ params: { page: 1, limit: 1000 } })).data ?? []
  if (!all.length) throw new NotApplicable('There are no festive offers on this environment')
  const page = offers.body.data ?? []
  return [...judgeOffers(all), ...judgeOfferTable(page, (await readTableRows(s, { minCells: 8 })).filter((r) => r[1]))]
}

// ---- FAQs (/faq, /faq-category, /faq-category/dropdown/list) ----

const key = (v) => clean(v).toLowerCase().replace(/\s+/g, ' ')

/** FAQs and their categories: text present, category consistent and listed, no repeated question or label, the form's dropdown = active categories. */
export function judgeFaqs({ faqs, categories, dropdown }) {
  const problems = []
  const ids = new Set(categories.map((c) => c.id))
  const questions = new Set()
  for (const f of faqs) {
    const who = `FAQ "${clean(f.question) || f.id}"`
    if (!clean(f.question)) problems.push(`FAQ ${f.id} has no question`)
    if (!clean(f.answer)) problems.push(`${who} has no answer`)
    if (questions.has(key(f.question))) problems.push(`${who} repeats another question`)
    questions.add(key(f.question))
    if (f.faqCategory && !ids.has(f.faqCategory.id)) problems.push(`${who} is in category "${f.faqCategory.label}", which is not on the Categories tab`)
    if (f.faqCategory && f.categoryId !== f.faqCategory.id) problems.push(`${who} has categoryId ${f.categoryId} but its category is ${f.faqCategory.id}`)
  }
  const labels = new Set()
  for (const c of categories) {
    if (!clean(c.label)) problems.push(`FAQ category ${c.id} has no label`)
    if (labels.has(key(c.label))) problems.push(`FAQ category label "${clean(c.label)}" is used twice`)
    labels.add(key(c.label))
  }
  const offered = new Set(dropdown.map((d) => d.id))
  for (const c of categories) if (c.status && !offered.has(c.id) && labels.has(key(c.label))) problems.push(`The FAQ form's category list misses active category "${clean(c.label)}"`)
  return [...new Set(problems)]
}

/** Categories table ([Sr, Label, Status, Action]) and FAQs table (['', Sr, Question, Category, Action]) against their API pages, in order. */
export function judgeFaqTables(catPage, catRows, faqPage, faqRows) {
  const problems = []
  if (catRows.length !== catPage.length) problems.push(`The FAQ Categories table shows ${catRows.length} rows but the API page has ${catPage.length}`)
  catPage.forEach((c, i) => {
    const row = catRows[i]
    if (!row) return
    if (row[1] !== clean(c.label)) problems.push(`FAQ Categories table row ${i + 1} shows "${row[1]}" but the API has "${clean(c.label)}"`)
    else if ((row[2] === 'ON') !== Boolean(c.status)) problems.push(`FAQ category "${clean(c.label)}": the table shows ${row[2]} but the API says ${c.status ? 'on' : 'off'}`)
  })
  if (faqRows.length !== faqPage.length) problems.push(`The FAQs table shows ${faqRows.length} rows but the API page has ${faqPage.length}`)
  faqPage.forEach((f, i) => {
    const row = faqRows[i]
    if (!row) return
    if (row[2] !== clean(f.question)) problems.push(`FAQs table row ${i + 1} shows "${row[2]}" but the API has "${clean(f.question)}"`)
    else if (row[3] !== clean(f.faqCategory?.label)) problems.push(`FAQ "${clean(f.question)}": the table shows category "${row[3]}" but the API has "${clean(f.faqCategory?.label)}"`)
  })
  return problems
}

/** Both FAQ tabs: every FAQ and category (one large page each) judged, the dropdown compared, and each table against its API page. */
export async function checkFaqs(s) {
  const { cats } = await capturePageApi(s, { cats: (u) => u.includes('/faq-category?') }, () => s.goto('/master-directory/faqs/list-faqs'))
  const catRows = (cats.body.result ?? []).length ? await readTableRows(s, { minCells: 3 }) : []
  const api = await capturePageApi(s, { faq: (u) => u.includes('/faq?'), drop: (u) => u.includes('/faq-category/dropdown/list') }, () => s.page.getByRole('tab', { name: 'FAQs' }).click())
  const faqs = (await api.faq.refetch({ params: { page: 1, limit: 1000 } })).result ?? []
  const categories = (await cats.refetch({ params: { page: 1, limit: 1000 } })).result ?? []
  if (!faqs.length && !categories.length) throw new NotApplicable('There are no FAQs or FAQ categories on this environment')
  const faqRows = (api.faq.body.result ?? []).length ? (await readTableRows(s, { minCells: 4 })).filter((r) => r[2]) : []
  return [...judgeFaqs({ faqs, categories, dropdown: Array.isArray(api.drop.body) ? api.drop.body : [] }), ...judgeFaqTables(cats.body.result ?? [], catRows, api.faq.body.result ?? [], faqRows)]
}

// ---- Razorpay ledgers (/rzp-acc-ledger, /rzp-acc-ledger/view-breakdown/:id) ----

/** An amount as the ledger pages print it: "₹ -2,441.00" (Indian grouping). */
export const rupees = (n) => `₹ ${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`

/** One account holder: the list balance = its page's balance = credits less debits; total = entries; entries debit/credit above 0. */
export function judgeLedger(holder, breakdown) {
  const who = `Ledger "${clean(holder.name)}"`
  const problems = []
  const bal = Number(breakdown.accHolder?.balance)
  const entries = breakdown.ledger ?? []
  if (Number(holder.balance) !== bal) problems.push(`${who}: the list shows balance ${holder.balance} but its page has ${bal}`)
  const net = Math.round(entries.reduce((t, x) => t + (x.status === 'credit' ? 1 : x.status === 'debit' ? -1 : 0) * Number(x.amount), 0) * 100) / 100
  if (net !== bal) problems.push(`${who}: balance ${bal} is not credits less debits (${net})`)
  if (Number(breakdown.total) !== entries.length) problems.push(`${who}: the API says ${breakdown.total} entries but returned ${entries.length}`)
  for (const x of entries) {
    if (!['debit', 'credit'].includes(x.status)) problems.push(`${who}: an entry has status "${x.status}" (expected debit or credit)`)
    if (!(Number(x.amount) > 0)) problems.push(`${who}: an entry has amount ${x.amount} (expected above 0)`)
  }
  return problems
}

/** Ledger list rows ([Sr, Name, City, Balance, Action]) against the API, in order. */
export function judgeLedgerTable(holders, uiRows) {
  const problems = uiRows.length === holders.length ? [] : [`The Razorpay ledger table shows ${uiRows.length} rows but the API has ${holders.length}`]
  holders.forEach((h, i) => {
    const row = uiRows[i]
    if (!row) return
    const who = `Ledger "${clean(h.name)}"`
    if (row[1] !== clean(h.name)) problems.push(`Razorpay ledger row ${i + 1} shows "${row[1]}" but the API has "${clean(h.name)}"`)
    if (row[2] !== clean(h.city?.city)) problems.push(`${who}: the table shows city "${row[2]}" but the API has "${clean(h.city?.city)}"`)
    if (row[3] !== rupees(h.balance)) problems.push(`${who}: the table shows balance "${row[3]}" but the API has "${rupees(h.balance)}"`)
  })
  return problems
}

/** One ledger page: shows the current balance, and its transactions ([Date, Type, Amount, Action]) are the API page's entries in order. */
export function judgeLedgerPage(holder, breakdown, text, uiRows) {
  const who = `Ledger "${clean(holder.name)}"`
  const problems = []
  if (!text.includes(rupees(breakdown.accHolder?.balance))) problems.push(`${who}: the page does not show the current balance ${rupees(breakdown.accHolder?.balance)}`)
  const entries = breakdown.ledger ?? []
  if (uiRows.length !== entries.length) problems.push(`${who}: the page shows ${uiRows.length} transactions but the API page has ${entries.length}`)
  entries.forEach((x, i) => {
    const row = uiRows[i]
    if (!row) return
    if (row[1] !== x.status.toUpperCase()) problems.push(`${who}: transaction ${i + 1} shows ${row[1]} but the API has ${x.status.toUpperCase()}`)
    // the page prints the sign before the symbol: "- ₹ 234.00"
    else if (!row[2].endsWith(rupees(x.amount))) problems.push(`${who}: transaction ${i + 1} shows ${row[2]} but the API has ${rupees(x.amount)}`)
  })
  return problems
}

/** Every account holder's ledger (one large page each), the list table, and the first holder's page. */
export async function checkRzpLedgers(s) {
  const { list } = await capturePageApi(s, { list: (u) => u.includes('/rzp-acc-ledger?') }, () => s.goto('/master-directory/rzp-ledger'))
  const holders = Array.isArray(list.body) ? list.body : []
  if (!holders.length) throw new NotApplicable('There are no Razorpay ledger accounts on this environment')
  const problems = judgeLedgerTable(holders, (await readTableRows(s, { minCells: 4 })).filter((r) => r[1]))
  const first = holders[0]
  const { bd } = await capturePageApi(s, { bd: (u) => u.includes(`/view-breakdown/${first.id}`) }, () => s.goto(`/master-directory/rzp-ledger/${first.id}`))
  const pageRows = (bd.body.ledger ?? []).length ? (await readTableRows(s, { minCells: 3 })).filter((r) => r[1]) : []
  problems.push(...judgeLedgerPage(first, bd.body, await s.page.evaluate(() => document.body.innerText.replace(/\n+/g, ' | ')), pageRows))
  for (const h of holders) problems.push(...judgeLedger(h, await bd.refetch({ replace: [first.id, h.id], params: { page: 1, limit: 1000 } })))
  return problems
}

// ---- list tables against the API answer the page loaded ----

const num = (text) => Number(String(text ?? '').replace(/[^\d.-]/g, ''))
const onOff = (b) => (b ? 'ON' : 'OFF')

/** Lists whose readers feed app or mutating journeys: each table's cells (left, by column) against the API fields the page loaded (right). */
export const LIST_API = [
  // first: NGO payments loads /payment-mode too, and the app then reuses that answer without asking again. The API sends every mode;
  // the table pages them by ten
  { name: 'Payment modes', path: '/master-directory/payment-modes/list-payment-modes', api: (u) => /\/payment-mode(\?|$)/.test(u), rows: (b) => (Array.isArray(b) ? b.slice(0, 10) : []),
    fields: { name: [(c) => c[1], (a) => a.name], description: [(c) => c[2], (a) => a.description], status: [(c) => c[3], (a) => onOff(a.active)] } },
  { name: 'NGOs', path: '/master-directory/NGOs', api: (u) => u.includes('/ngo/get-all-ngos?'), rows: (b) => b?.data ?? [],
    fields: { name: [(c) => c[1], (a) => a.n_name], mobile: [(c) => c[2], (a) => a.n_contact], email: [(c) => c[3], (a) => a.n_email], 'area of service': [(c) => c[4], (a) => a.area_of_operation], visibility: [(c) => c[5], (a) => onOff(a.n_active)] } },
  { name: 'NGO payments', path: '/settlements/NGO-payments', api: (u) => u.includes('/ngo/get-payment-ngos?'), rows: (b) => b?.data ?? [],
    fields: { name: [(c) => c[1], (a) => a.n_name], paid: [(c) => num(c[2]), (a) => a.paid], pending: [(c) => num(c[3]), (a) => a.pending], mobile: [(c) => c[4], (a) => a.n_contact], email: [(c) => c[5], (a) => a.n_email] } },
  { name: 'Cities', path: '/master-directory/city', api: (u) => /\/city\?/.test(u), rows: (b) => b?.data ?? [],
    fields: { city: [(c) => c[1], (a) => a.city], state: [(c) => c[2], (a) => a.state] } },
  { name: 'Rate card categories', path: '/master-directory/rate-card/list-rate-card', city: true, api: (u) => u.includes('/recyclable-category?'), rows: (b) => b?.result ?? [],
    fields: { name: [(c) => c[1], (a) => a.name], materials: [(c) => num(c[2]), (a) => a.materials], 'active materials': [(c) => num(c[3]), (a) => a.active_materials], visibility: [(c) => c[5], (a) => onOff(a.active)] } },
  { name: 'Pickup executives', path: '/master-directory/pickup-executives/list-pickup-executives', city: true, api: (u) => u.includes('/delivery-executive?'), rows: (b) => b?.result ?? [],
    fields: { name: [(c) => c[1], (a) => a.name], mobile: [(c) => c[2], (a) => a.phone], email: [(c) => c[3], (a) => a.email], status: [(c) => c[4], (a) => (a.status ? 'Active' : 'Inactive')], pickups: [(c) => c[5], (a) => onOff(a.pickup_orders)], 'eco store': [(c) => c[6], (a) => onOff(a.ecostore_orders)] } },
  // the Manager cell numbers each manager: "1 Asha 2 Ravi"
  { name: 'Warehouses', path: '/master-directory/warehouse-and-manager/warehouse-list', city: true, api: (u) => u.includes('/ware-house?'), rows: (b) => b?.data ?? [],
    fields: { 'area name': [(c) => c[1], (a) => a.area_name], city: [(c) => c[2], (a) => a.city], pincode: [(c) => c[3], (a) => a.pincode], managers: [(c) => c[4], (a) => (a.manager ?? []).map((m, i) => `${i + 1} ${m?.name ?? ''}`).join(' ')] } },
  { name: 'Warehouse managers', path: '/master-directory/warehouse-and-manager/warehouse-list', city: true, tab: 'Manager', api: (u) => u.includes('/warehouse-manager?'), rows: (b) => b?.data ?? [],
    fields: { name: [(c) => c[1], (a) => a.name], mobile: [(c) => c[2], (a) => a.mobile], 'assigned warehouse': [(c) => c[3], (a) => a.assigned_warehouse], status: [(c) => c[4], (a) => (a.status ? 'Active' : 'Inactive')], 'expense admin': [(c) => c[5], (a) => onOff(a.expense_admin)] } }
]

/** Each list in LIST_API: the first page (of its tab) of its table equals the API answer the page loaded last (after the city switch, if it has one). Read-only. */
export async function checkListsAgainstApi(session, { city = null } = {}) {
  const problems = []
  for (const list of LIST_API) {
    const api = await captureLastApi(session, list.api, async () => {
      await session.goto(list.path)
      if (list.city && city) await session.ensureCity(city)
      if (list.tab) await session.page.locator('.ant-tabs-tab', { hasText: new RegExp(`^${list.tab}$`) }).first().click()
    })
    const cells = await readTableRows(session, { minCells: 3, timeout: 10000 }).catch(() => []) // an empty list renders no row
    if (!api) problems.push(`${list.name}: the page made no list request, so its table cannot be compared`)
    else problems.push(...judgeRowsAgainstApi(cells, list.rows(api.body), list.fields, list.name))
  }
  return problems
}

/**
 * Every dashboard widget against the API answer the page itself loaded: rows, columns, Total rows, summary pills and the city
 * scoping of each request. A widget is tied to its own endpoint (WIDGET_SOURCES), a column to the API field that equals it in every
 * row. A widget missing from the map falls back to the answer that agrees best, with a note. Read-only.
 *
 * Markup (web-admin src/components/cmpDashboard): a widget is `.eco-section` with an <h4> title, `.eco-summary-pill`s and a
 * `table.eco-table` whose <tfoot> is the Total row. Values go through formatNumber/formatMoney (utils.ts), and formatNumber shows a
 * missing field as 0: a column of zeros that no API field gives is a widget reading a field the API does not send.
 */

const DATE = /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$|^\d{4}-\d{2}-\d{2}/
const PRIVATE = /mobile|phone|email|executive no/i
// these headers hold averages, ratios or ratings: a Total row cannot be their sum
const NOT_SUMMED = /average|avg|%|margin|rating/i
// these headers count things: exact whole numbers that are never rounded, so their Total must add up exactly
const COUNTED = /orders?\b|count|users?\b|customers?\b|pickups?\b|\bno\.|number of/i
// shortcut: endpoints the dashboard asks for every city at once (web-admin eps.js sends no city or warehouse for them); update when eps.js scopes them
export const GLOBAL_ENDPOINTS = ['/analysis/new-user-analysis', '/analysis/survey', '/analysis/user-survey-record', '/analysis/offers-analysis', '/analysis/cashback-analysis']

/** The number a cell shows (₹, commas, %, units removed), or null for text, dates, phone numbers and '-'. */
export function cellNumber(text) {
  const t = String(text ?? '').replace(/ /g, ' ').trim()
  if (!t || t === '-' || DATE.test(t) || /^\d{10}$/.test(t)) return null
  const m = /^(?:₹\s*)?(-?[\d,]*\.?\d+)\s*(?:%|[a-zA-Z]{1,5})?$/.exec(t)
  return m ? Number(m[1].replace(/,/g, '')) : null
}

/** The parts of a cell: "2/0" is two numbers (cancelled orders), "1 / 3 / 1" three (Area-wise P/C/C); a date or anything else one or none. */
export const cellParts = (text) => (/^\s*\d+(\s*\/\s*\d+)+\s*$/.test(String(text)) && !DATE.test(String(text).trim()) ? String(text).split('/').map(cellNumber) : [cellNumber(text)])

/** An API row flattened to {key: number|null}: nested objects become "parent.child"; numeric strings become numbers. */
export function flattenRow(row, prefix = '') {
  const out = {}
  for (const [k, v] of Object.entries(row ?? {})) {
    const key = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out, flattenRow(v, key))
    else if (v === null) out[key] = null
    else if (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()))) out[key] = Number(v)
  }
  return out
}

/**
 * A flattened row plus "sum(*.leaf)" for every leaf name under two or more parents: a Total column is often the row sum across
 * them (B2B Cancelled Orders: Total = every reason's .total), so it is compared with that sum, not with one reason that happens to agree.
 */
export function withLeafSums(flat) {
  const groups = {}
  for (const k of Object.keys(flat)) if (k.includes('.')) (groups[k.slice(k.lastIndexOf('.') + 1)] ??= []).push(k)
  const out = { ...flat }
  for (const [leaf, keys] of Object.entries(groups)) if (keys.length >= 2) out[`sum(*.${leaf})`] = keys.reduce((a, k) => a + (flat[k] ?? 0), 0)
  return out
}

/** The row lists inside an answer: the answer itself when it is a list, else each list of objects one level down. */
export function apiTables(body) {
  if (Array.isArray(body)) return [{ path: '', rows: body }]
  if (!body || typeof body !== 'object') return []
  return Object.entries(body).filter(([, v]) => Array.isArray(v) && v.every((x) => x && typeof x === 'object' && !Array.isArray(x))).map(([k, v]) => ({ path: k, rows: v }))
}

/** Every number anywhere in an answer (for summary pills and KPI cards). */
export function numbersIn(body, out = []) {
  if (body === null || body === undefined) return out
  if (typeof body === 'number') out.push(body)
  else if (typeof body === 'string' && /^-?\d+(\.\d+)?$/.test(body.trim())) out.push(Number(body))
  else if (typeof body === 'object') for (const v of Object.values(body)) numbersIn(v, out)
  return out
}

/** formatNumber rounds counts to whole numbers and money to 2 decimals; a missing value (null) is shown as 0. */
export const shows = (screen, api) => (api === null ? screen === 0 : Math.abs(screen - api) <= 0.011 || (Number.isInteger(screen) && Math.round(api) === screen))

// the parameters a city switch changes; every other parameter (year, status, ...) tells two widgets on one endpoint apart
// shortcut: a cache-busting parameter would keep an old city's answer too; add its name here if the dashboard starts sending one
const SCOPE_PARAMS = new Set(['city', 'cityId', 'warehouseIds', 'warehouseId'])

/** "/analysis/collection-analysis user": the endpoint and its kind (type or orderType). */
export function baseKey(url) {
  const u = new URL(url)
  const kind = u.searchParams.get('type') ?? u.searchParams.get('orderType')
  return `${u.pathname.replace(/\/[0-9a-f-]{36}$/i, '')}${kind ? ` ${kind}` : ''}`
}

/** One name per widget request ("/analysis/x user year=2026"), the same for every city, so a refetch after a city switch replaces the older answer. */
export function requestKey(url) {
  const extra = [...new URL(url).searchParams].filter(([k]) => !SCOPE_PARAMS.has(k) && k !== 'type' && k !== 'orderType').map(([k, v]) => `${k}=${v}`).sort()
  return [baseKey(url), ...extra].join(' ')
}

/** The last answer per widget request, in the order they were first asked. */
export function lastPerRequest(responses) {
  const by = new Map()
  for (const r of responses) by.set(requestKey(r.url), r)
  return [...by.values()]
}

/** Numeric columns of a screen table, with "a/b" cells split into sub-columns: [{name, values[]}]. */
function screenColumns(table) {
  const cols = []
  table.head.forEach((h, j) => {
    const parts = table.rows.map((r) => cellParts(r[j]))
    const width = Math.max(0, ...parts.map((p) => p.length))
    for (let k = 0; k < width; k++) {
      const values = parts.map((p) => (p.length === width ? p[k] : null))
      if (values.some((v) => v !== null)) cols.push({ name: width > 1 ? `${h} (part ${k + 1})` : h, header: h, values })
    }
  })
  return cols
}

/**
 * How one screen table compares with one API row list (same length, same order): {matched, cells, problems, notes}. A column is
 * fine when one API field equals it in every row. When the best field equals it in most rows but not all, the other rows are
 * problems; a column of zeros that no field gives is a problem; any other column is computed on screen and only noted.
 */
export function compareTable(title, table, rows) {
  const flat = rows.map((r) => withLeafSums(flattenRow(r)))
  const keys = [...new Set(flat.flatMap(Object.keys))]
  const problems = []
  const notes = []
  let matched = 0
  let cells = 0
  table.head.forEach((h, j) => {
    if (table.rows.every((r) => String(r[j] ?? '').trim() === '-')) notes.push(`${title}: "${h}" shows "-" in every row, so it was not compared (the API may not send it, or sends it empty)`)
  })
  for (const col of screenColumns(table)) {
    const filled = col.values.map((v, i) => [v, i]).filter(([v]) => v !== null)
    cells += filled.length
    // a row without the field: formatNumber shows a missing value as 0, like null
    const hits = (k) => filled.filter(([v, i]) => shows(v, flat[i][k] ?? null)).length
    const best = keys.map((k) => [k, hits(k)]).sort((a, b) => b[1] - a[1])[0] ?? [null, 0]
    if (best[1] === filled.length) { matched += filled.length; continue }
    if (filled.every(([v]) => v === 0)) { problems.push(`${title}: "${col.name}" shows 0 in every row, and no field of the API answer gives those values (the widget reads a field the API does not send)`); continue }
    // a real majority of at least two rows: one chance match (analytics answers are full of 0 and 1) is not enough
    if (best[1] >= 2 && best[1] * 2 > filled.length) {
      matched += best[1]
      for (const [v, i] of filled) if (!shows(v, flat[i][best[0]] ?? null)) problems.push(PRIVATE.test(col.header) ? `${title}: row ${i + 1} "${col.name}" differs from the API` : `${title}: row ${i + 1} "${col.name}" shows ${v}, the API field ${best[0]} gives ${flat[i][best[0]] ?? 'nothing'}`)
      continue
    }
    notes.push(`${title}: "${col.name}" is computed on the screen (no API field equals it), not compared`)
  }
  return { matched, cells, problems, notes }
}

/** Total row problems: each summed column's Total equals the sum of its rows; a Total that adds up averages is a note. */
export function judgeTotalRow(title, table) {
  const problems = []
  const notes = []
  if (!table.foot?.length || table.rows.length === 0) return { problems, notes }
  table.head.forEach((h, j) => {
    const total = cellNumber(table.foot[j])
    if (total === null || j === 0) return
    const values = table.rows.map((r) => cellNumber(r[j]))
    if (values.some((v) => v === null)) return
    const sum = values.reduce((a, b) => a + b, 0)
    // money is shown to 2 decimals; other whole numbers that are not counts (kg) are rounded per cell (formatNumber), so their
    // sum drifts by less than 0.5 a row
    const rounded = !COUNTED.test(h) && [total, ...values].every(Number.isInteger)
    const off = Math.abs(total - sum)
    const wrong = rounded ? off >= 0.5 * table.rows.length : off > 0.011 * table.rows.length
    if (NOT_SUMMED.test(h)) {
      if (table.rows.length > 1 && !wrong) notes.push(`${title}: the Total row adds up the "${h}" of every row (${total}), which is not an average (HYPOTHESIS: web-admin sums this column with sumField)`)
      return
    }
    if (wrong) problems.push(`${title}: Total "${h}" is ${total}, its rows add up to ${Math.round(sum * 100) / 100}`)
  })
  return { problems, notes }
}

/**
 * One widget against every answer the page loaded: the screen table is compared with the API row list of the same length that
 * agrees best. A table that no answer of its length agrees with at all is a problem. Returns {problems, notes, source}.
 */
export function judgeWidget({ title, table }, answers) {
  if (!table.rows.length) return { problems: [], notes: [], source: null }
  if (!screenColumns(table).length) return { problems: [], notes: [`${title}: the table shows no numbers, so it was not compared with the API`], source: null }
  const tries = []
  for (const a of answers) for (const t of apiTables(a.body)) if (t.rows.length === table.rows.length) tries.push({ source: `${requestKey(a.url)}${t.path ? ` .${t.path}` : ''}`, ...compareTable(title, table, t.rows) })
  const total = judgeTotalRow(title, table)
  const best = tries.sort((a, b) => b.matched - a.matched || a.problems.length - b.problems.length)[0]
  if (!best || best.matched === 0) {
    const sizes = [...new Set(answers.flatMap((a) => apiTables(a.body).map((t) => t.rows.length)))].sort((a, b) => a - b)
    return { problems: [`${title}: the table shows ${table.rows.length} row(s) and no API answer the page loaded agrees with it (answer sizes: ${sizes.join(', ') || 'none'})`, ...total.problems], notes: total.notes, source: null }
  }
  return { problems: [...best.problems, ...total.problems], notes: [...best.notes, ...total.notes], source: best.source }
}

/** The summary pills and the fields of the answer's countAndAmount[0] they show, first one set wins (web-admin RecentPerformance.tsx). */
const PILL_FIELDS = {
  'Total B2C orders': ['total_b2c_orders'],
  'Total B2B orders': ['total_b2b_orders', 'total_orders'],
  'Total orders value': ['total_order_amount', 'total_order_value']
}

/** Summary pills ("Total B2C orders : 7"): each equals its own field; one not in PILL_FIELDS must at least be somewhere in the answers. */
export function judgeFigures(figures, answers) {
  const all = answers.flatMap((a) => numbersIn(a.body))
  const summaries = answers.map((a) => a.body?.countAndAmount).filter(Array.isArray).at(-1)
  const problems = []
  for (const { title, text } of figures) {
    const n = cellNumber(String(text).split(/[:\n]/).pop())
    const fields = PILL_FIELDS[String(text).split(':')[0].trim()]
    if (fields && summaries) {
      const row = summaries[0]
      const shown = `${title}: "${String(text).replace(/\s+/g, ' ').trim()}"`
      const field = fields.find((f) => row?.[f] != null)
      const api = field ? Number(row[field]) : null // no summary row, or a null: the pill shows 0 or "-"
      if (row && !fields.some((f) => f in row)) problems.push(`${shown}, but the API does not send its field ${fields.join(' or ')}`)
      else if (n === null ? api !== null : !shows(n, api)) problems.push(`${shown}, the API field ${field ?? fields[0]} gives ${api}`)
      continue
    }
    if (n !== null && !all.some((x) => shows(n, x))) problems.push(`${title}: "${String(text).replace(/\s+/g, ' ').trim()}" is not in any API answer the page loaded`)
  }
  return problems
}

/**
 * City scoping of the widget requests. A request must carry the selected city (city=) or the city's warehouses (warehouseIds=);
 * every warehouse-scoped request must send the same warehouses. Endpoints in GLOBAL_ENDPOINTS and the Eco Store executive report
 * are for every city and are skipped.
 */
export function judgeWidgetScope(urls, cityId) {
  const problems = []
  const sets = new Map()
  for (const url of urls) {
    const u = new URL(url)
    const name = requestKey(url)
    if (GLOBAL_ENDPOINTS.some((g) => u.pathname.endsWith(g) || u.pathname.includes(`${g}/`)) || u.searchParams.get('orderType') === 'ecostore') continue
    const city = u.searchParams.get('city')
    const wh = u.searchParams.get('warehouseIds')
    if (!city && !wh) problems.push(`${name}: the request carries neither the selected city nor its warehouses, so the widget shows every city`)
    if (city && cityId && city !== cityId) problems.push(`${name}: the request asks for another city than the one selected`)
    if (wh) sets.set(name, wh.split(',').map((x) => x.trim()).filter(Boolean).sort().join(','))
  }
  const counts = new Map()
  for (const s of sets.values()) counts.set(s, (counts.get(s) ?? 0) + 1)
  const usual = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
  for (const [name, s] of sets) if (s !== usual) problems.push(`${name}: the request sends other warehouses than the rest of the dashboard`)
  return problems
}

/**
 * The endpoint of each widget (as baseKey names it), by title; a title used several times lists them in page order. Without this
 * a table was paired with whichever answer of its length agreed best, and a broken one passed: OBSERVED 2026-12-17, Monthly New
 * Users (four columns of zeros) was "confirmed" by the B2B orders answer, which also has 12 rows full of zeros.
 * shortcut: titles and order come from web-admin cmpDashboard; a new widget needs a line here (until then it is only guessed, with a note)
 */
export const WIDGET_SOURCES = {
  B2C: ['/analysis/weekly-pickup-analysis user', '/analysis/monthly-order-details-b2c', '/pickup-executive/monthly-report b2c'],
  B2B: ['/analysis/weekly-pickup-analysis business', '/analysis/monthly-order-details-b2b', '/pickup-executive/monthly-report b2b'],
  'B2C Cancelled Orders': ['/analysis/get-cancelled-orders b2c'],
  'B2B Cancelled Orders': ['/analysis/get-cancelled-orders b2b'],
  'B2C Collection': ['/analysis/collection-analysis user'],
  'B2B Collection': ['/analysis/collection-analysis business'],
  'Bulk Sales': ['/analysis/monthly-bulk-analysis'],
  'Second Hand Sales': ['/analysis/individual-sales-analysis'],
  'Materials Sold (Bulk)': ['/analysis/top-material-analysis bulked'],
  'Materials Sold (Individual)': ['/analysis/top-material-analysis individual'],
  'Top Vendors': ['/analysis/vendor-analysis'],
  'Slot analysis': ['/analysis/slot-analysis'],
  'Profit reports': ['/analysis/profit-reports-and-stock'],
  'Inward Price Impact': ['/analysis/actual-report'],
  'Eco Store': ['/pickup-executive/monthly-report ecostore'],
  'Pickup expenses': ['/analysis/pickup-expense'],
  'Monthly New Users': ['/analysis/new-user-analysis'],
  'Survey Records': ['/analysis/user-survey-record'],
  'Festive offers': ['/analysis/offers-analysis'],
  'Cashback referral': ['/analysis/cashback-analysis'],
  Areas: ['/analysis/area-wise-analysis']
}

const KPIS = '/analysis/KPIs'
const CHARGES = '/analysis/pickup-charge-analysis'
/** The KPI tabs: each card's title and the API field it shows (web-admin UpperKpis.tsx). Area-wise analysis holds a table instead. */
export const KPI_TABS = {
  Users: { source: KPIS, cards: { 'Total app installs': 'numberOfUsers', 'Total B2B customers': 'numberOfB2BUsers', 'Total B2C customers': 'B2CCustomers' } },
  Orders: { source: KPIS, cards: { 'Total B2B orders': 'numberOfB2BOrders', 'New Users B2C orders': 'currentMonthUsersOrders', 'Total B2C orders': 'numberOfB2COrder' } },
  Revenue: { source: KPIS, cards: { 'B2B Average order value': 'averageB2BOrderValue', 'B2C Average order value': 'averageB2COrderValue', 'Total bulk sale': 'bulkedSale', 'Total second hand sale': 'individualSale' } },
  Charges: {
    source: CHARGES,
    cards: {
      'Orders with Pickup Charge': 'charges.order_count_with_pickup_charge',
      'Amount Collected (Pickup)': 'charges.order_amount_collected_with_pickup_charge',
      'PG Collected ≤ 1000': 'charges.pg_charges_collected_lte_thousand',
      'PG Should ≤ 1000': 'charges.pg_charges_should_be_collected_lte_thousand',
      'PG Collected ≤ 25000': 'charges.pg_charges_collected_lte_twenty_five_thousand',
      'PG Should ≤ 25000': 'charges.pg_charges_should_be_collected_lte_twenty_five_thousand',
      'PG Collected ≥ 25000': 'charges.pg_charges_collected_gte_twenty_five_thousand',
      'PG Should ≥ 25000': 'charges.pg_charges_should_be_collected_gte_twenty_five_thousand'
    }
  },
  Ecocash: {
    source: CHARGES,
    cards: {
      'We Owe Users': 'ecocash.total_we_owe_users',
      'Users Owe Us': 'ecocash.total_users_owe_us',
      'Net Total': 'ecocash.total',
      'Users Positive Balance': 'ecocash.users_with_positive_balance',
      'Users Negative Balance': 'ecocash.users_with_negative_balance',
      'Zero Balance Users': 'ecocash.users_with_zero_balance',
      'Users With Referrals': 'ecocash.total_users_with_referrals'
    }
  }
}
export const AREA_TAB = 'Area-wise analysis'

/** The answers of one endpoint; the API may sit under an environment prefix (/sandbox/analysis/...). */
export const answersFrom = (answers, source) => answers.filter((a) => baseKey(a.url).endsWith(source))

/** The rows a widget lists: the answer itself, or its `data` / `tableData` list. */
const listedRows = (body) => [body, body?.data, body?.tableData].find(Array.isArray) ?? []

/** Each section with its endpoint and a name that tells repeated titles apart. source is null when the map does not place it. */
export function placeSections(sections) {
  const seen = {}
  return sections.map((sec) => {
    const sources = Object.hasOwn(WIDGET_SOURCES, sec.title) ? WIDGET_SOURCES[sec.title] : []
    const nth = (seen[sec.title] = (seen[sec.title] ?? 0) + 1) - 1
    // a widget added or hidden under a repeated title shifts the order: guess rather than blame the wrong API
    const known = sections.filter((x) => x.title === sec.title).length === sources.length
    const source = known ? sources[nth] : null
    return { ...sec, source, label: source && sources.length > 1 ? `${sec.title} (${source.split('/').pop()})` : sec.title }
  })
}

/** An answer that can be compared: not refused, not lost, and JSON. */
const readable = (a) => a.body !== undefined && !(a.status >= 400)

/** True when any of the texts ("label : 7", "title\n7") shows a number other than 0. */
const showsFigure = (texts) => texts.some((t) => cellNumber(String(t).split(/[:\n]/).pop()))

/**
 * Every widget against its own endpoint's answers: tables, "No data", and summary pills. Returns {problems, notes, widgets}.
 * `asked` also holds the requests that failed (those are reported by themselves): a widget that shows nothing and asked nothing is
 * a note, because the page does not call every API every time (no survey exists, the city has no warehouse).
 */
export function judgeSections(sections, answers, asked = answers) {
  const problems = []
  const notes = []
  const widgets = []
  for (const { label, source, tables, pills } of placeSections(sections)) {
    if (!source) notes.push(`${label}: this widget (or how often its title appears) is not in WIDGET_SOURCES, so its API was guessed`)
    const own = source ? answersFrom(answers, source) : answers
    const filled = tables.filter((t) => t.rows.length)
    if (!own.length) {
      if (filled.length || showsFigure(pills)) problems.push(`${label}: its API (${source}) gave no answer, so what it shows cannot be trusted`)
      else if (!source || !answersFrom(asked, source).length) notes.push(`${label}: shows no data and did not ask its API (${source ?? 'unknown'}), for example no survey or no warehouse in this city, so it was not compared`)
    } else {
      for (const table of filled) {
        const r = judgeWidget({ title: label, table }, own)
        problems.push(...r.problems)
        notes.push(...r.notes)
        widgets.push({ title: label, rows: table.rows.length, source: r.source })
      }
      if (!filled.length && source) {
        const sent = listedRows(own.at(-1).body).length
        if (sent) problems.push(`${label}: the widget shows no rows, but its API (${source}) sent ${sent}`)
        widgets.push({ title: label, rows: 0, source: requestKey(own.at(-1).url) })
      }
      problems.push(...judgeFigures(pills.map((text) => ({ title: label, text })), own))
    }
  }
  return { problems, notes, widgets }
}

/** The cards of one KPI tab, each against its own API field. `cards` are the cards' texts ("title\nvalue"). */
export function judgeKpiTab(tab, cards, answers, asked = answers) {
  const { source, cards: fields } = KPI_TABS[tab]
  const body = answersFrom(answers, source).at(-1)?.body
  if (!body) {
    if (!cards.length || showsFigure(cards)) return { problems: [`KPI tab ${tab}: its API (${source}) gave no answer`], notes: [] }
    return { problems: [], notes: answersFrom(asked, source).length ? [] : [`KPI tab ${tab}: shows no figures and did not ask its API (${source}), for example no warehouse in this city, so it was not compared`] }
  }
  const api = flattenRow(body)
  const shown = new Map(cards.map((c) => { const lines = c.split('\n').map((x) => x.trim()).filter(Boolean); return [lines[0], lines.slice(1).join(' ')] }))
  const problems = []
  for (const [title, field] of Object.entries(fields)) {
    const name = `KPI tab ${tab}: "${title}"`
    if (!shown.has(title)) { problems.push(`${name} is not shown`); continue }
    const text = shown.get(title)
    const n = cellNumber(text)
    if (!(field in api)) problems.push(`${name} shows "${text}", but the API does not send its field ${field}`)
    else if (n === null ? api[field] !== null : !shows(n, api[field])) problems.push(`${name} shows "${text}", the API field ${field} gives ${api[field]}`)
  }
  const extra = [...shown.keys()].filter((t) => !Object.hasOwn(fields, t))
  return { problems, notes: extra.map((t) => `KPI tab ${tab}: the card "${t}" is not in KPI_TABS, so it was not compared`) }
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The period before the one a picker shows: "Dec 2026" -> Nov 2026, "2026" -> 2025; null when the text is not a month or year picker. */
export function previousPeriod(text) {
  const m = /^(?:([A-Z][a-z]{2}) )?(\d{4})$/.exec(String(text).trim())
  if (!m) return null
  const year = Number(m[2])
  if (!m[1]) return { pick: String(year - 1), year: year - 1, month: null, otherYear: false }
  const i = MONTH_NAMES.indexOf(m[1])
  if (i < 0) return null
  return i === 0 ? { pick: 'Dec', year: year - 1, month: 12, otherYear: true } : { pick: MONTH_NAMES[i - 1], year, month: i, otherYear: false }
}

/**
 * Did the widget ask its API for what was chosen? `asked` are the requests since the choice, failed ones included (a refused request
 * was still sent), `fits(searchParams)` says whether one carries it. Returns the readable answers that do, so the table is compared
 * with those and never with the older ones.
 */
export function judgeFilterRequest({ label, source, chose, fits }, asked) {
  const own = answersFrom(asked, source)
  if (!own.length) return { problems: [`${label}: choosing ${chose} sent no request, so the filter does nothing`], answers: [] }
  const right = own.filter((a) => fits(new URL(a.url).searchParams))
  return { problems: right.length ? [] : [`${label}: after choosing ${chose} the request does not ask for it`], answers: right.filter(readable) }
}

const sum = (rows, key) => rows.reduce((a, r) => a + (Number(r?.[key]) || 0), 0)

/**
 * Figures from different widgets that describe the same month (orders this month: Monthly orders, Slot analysis, Pickup executive
 * report). Reported as HYPOTHESIS notes, never failures: the owner has not said which of them must agree.
 */
export function crossWidgetNotes(answers, monthName) {
  const notes = []
  const find = (key) => answers.find((a) => baseKey(a.url) === key)?.body
  const month = String(monthName).toLowerCase()
  const kpis = find('/analysis/KPIs')
  if (kpis && typeof kpis === 'object') {
    const seen = new Map()
    for (const [k, v] of Object.entries(kpis)) {
      const n = Number(v)
      if (!Number.isFinite(n) || n < 100) continue
      if (seen.has(n)) notes.push(`HYPOTHESIS: the KPI fields ${seen.get(n)} and ${k} are both ${n}; check that two different figures are meant (for example app installs vs B2C customers)`)
      else seen.set(n, k)
    }
  }
  for (const [type, monthly, exec, slotKey] of [['B2C', '/analysis/monthly-order-details-b2c', '/pickup-executive/monthly-report b2c', 'b2c_count'], ['B2B', '/analysis/monthly-order-details-b2b', '/pickup-executive/monthly-report b2b', 'b2b_count']]) {
    const figures = []
    const m = apiTables(find(monthly))[0]?.rows.find((r) => String(r.month ?? '').trim().toLowerCase() === month)
    if (m) figures.push(`Monthly order details ${Number(m.total_orders)}`)
    const slots = find('/analysis/slot-analysis')
    if (Array.isArray(slots)) figures.push(`Slot analysis ${sum(slots, slotKey)}`)
    const e = find(exec)
    if (Array.isArray(e)) figures.push(`Pickup executive report ${sum(e, 'count')}`)
    const values = new Set(figures.map((f) => f.split(' ').pop()))
    if (figures.length >= 2 && values.size > 1) notes.push(`HYPOTHESIS: ${type} orders in ${monthName.trim()} differ between widgets: ${figures.join(', ')}. They may count different things (all orders, completed orders, assigned orders); confirm which must agree`)
  }
  return notes
}

function READ_WIDGETS() {
  const text = (n) => n.innerText.replace(/\s+/g, ' ').trim()
  const sections = [...document.querySelectorAll('.eco-section')].map((sec) => ({
    title: text(sec.querySelector('h4') ?? sec).slice(0, 60),
    pills: [...sec.querySelectorAll('.eco-summary-pill')].map(text),
    tables: [...sec.querySelectorAll('table.eco-table')].map((t) => {
      const head = [...t.querySelectorAll('thead th')].map(text)
      return {
        head,
        rows: [...t.querySelectorAll('tbody > tr')].map((r) => [...r.querySelectorAll(':scope > td')].map(text)).filter((c) => c.length === head.length),
        foot: [...t.querySelectorAll('tfoot td')].map(text)
      }
    })
  }))
  const kpis = [...document.querySelectorAll('.eco-kpi')].map((k) => k.innerText.trim())
  const loading = document.querySelectorAll('.eco-dashboard [class*="animate-pulse"], .eco-section [class*="animate-pulse"], .eco-kpi-skeleton').length
  return { sections, kpis, loading, cityId: localStorage.getItem('selectedCityId') }
}

const WIDGET_API = (url) => /\/analysis\/|\/pickup-executive\/monthly-report/.test(url)

/**
 * Records the page's own widget requests. settle() waits until none is running, nothing shows a skeleton and it has been quiet for
 * `quietMs` (at most `timeoutMs`), then reads the page: timing comes from the page, so a slow browser waits as long as it needs.
 */
export function recordWidgets(s, { timeoutMs = 90000 } = {}) {
  const requests = [] // {url, status, body, error}, in the order they were sent
  const reading = []
  const running = new Map()
  let lastAt = Date.now()
  const isWidget = (req) => req.method() === 'GET' && WIDGET_API(req.url())
  const onRequest = (req) => {
    if (!isWidget(req)) return
    // the slot is taken when the request is sent: a slow answer from before a city switch must not land after the newer one
    const slot = { url: req.url(), status: null, body: undefined, error: null }
    requests.push(slot)
    running.set(req, slot)
    lastAt = Date.now()
  }
  const onEnd = (req) => { if (running.delete(req)) lastAt = Date.now() }
  const onFailed = (req) => {
    const slot = running.get(req)
    if (slot) slot.error = req.failure()?.errorText ?? 'failed'
    onEnd(req)
  }
  const onResponse = (r) => {
    const slot = running.get(r.request())
    if (!slot) return
    slot.status = r.status()
    reading.push(r.json().then((body) => { slot.body = body }, () => {}))
  }
  const events = { request: onRequest, requestfinished: onEnd, requestfailed: onFailed, response: onResponse }
  for (const [e, f] of Object.entries(events)) s.page.on(e, f)
  return {
    count: () => requests.length,
    async settle(quietMs = 5000) {
      lastAt = Date.now()
      const end = Date.now() + timeoutMs
      for (;;) {
        await s.page.waitForTimeout(500)
        const read = await s.page.evaluate(READ_WIDGETS)
        if ((Date.now() - lastAt >= quietMs && !running.size && !read.loading && requests.length) || Date.now() > end) return read
      }
    },
    /** The newest of each request since `from`: `asked` is all of them, `answers` the readable ones; the rest are problems, never replaced by an older city's answer. */
    async answers(from = 0) {
      await Promise.all(reading)
      // the page itself drops requests when it navigates: not asked, not failed
      const asked = lastPerRequest(requests.slice(from).filter((r) => !/ERR_ABORTED/.test(r.error ?? '')))
      const why = (r) => (r.error ? `the request failed (${r.error})` : r.status === null ? 'the API did not answer in time' : `the API answered ${r.status}${r.status < 400 ? ' with something that is not JSON' : ''}`)
      return { asked, answers: asked.filter(readable), problems: asked.filter((r) => !readable(r)).map((r) => `${requestKey(r.url)}: ${why(r)}`) }
    },
    stop: () => { for (const [e, f] of Object.entries(events)) s.page.off(e, f) }
  }
}

async function openDashboard(s, rec, city) {
  await s.goto('/dashboard')
  if (city) await s.ensureCity(city)
  const read = await rec.settle()
  if (!rec.count()) throw new Error('The dashboard made no widget API requests (it may not have loaded)')
  return read
}

/**
 * Loads the dashboard for `city` and compares every widget with its own endpoint's answer, then opens each KPI tab and compares its
 * cards, and the Area-wise table. Returns {problems, notes, widgets}.
 */
export async function checkDashboardWidgets(s, { city } = {}) {
  const rec = recordWidgets(s)
  try {
    const read = await openDashboard(s, rec, city)
    const first = await rec.answers()
    const { problems, notes, widgets } = judgeSections(read.sections, first.answers, first.asked)
    notes.push(...crossWidgetNotes(first.answers, new Date().toLocaleString('en-US', { month: 'long' })))
    const tabs = s.page.locator('.eco-tab')
    const labels = (await tabs.allInnerTexts()).map((x) => x.trim())
    if (!labels.length) notes.push('This dashboard has no KPI tabs (a franchise dashboard), so no KPI card was compared')
    for (const tab of labels.length ? [...Object.keys(KPI_TABS), AREA_TAB] : []) {
      if (!labels.includes(tab)) { problems.push(`The KPI tab "${tab}" is missing`); continue }
      await tabs.nth(labels.indexOf(tab)).click()
      const now = await rec.settle(1500)
      const { answers, asked } = await rec.answers()
      const r = tab === AREA_TAB ? judgeSections(now.sections, answers, asked) : judgeKpiTab(tab, now.kpis, answers, asked)
      if (tab === AREA_TAB && !now.sections.length) problems.push(`The KPI tab "${tab}" shows no table`)
      problems.push(...r.problems)
      notes.push(...r.notes)
      widgets.push(...(r.widgets ?? [{ title: `KPI tab ${tab}`, rows: now.kpis.length, source: KPI_TABS[tab].source, what: 'card(s)' }]))
    }
    for (const t of labels.filter((x) => x !== AREA_TAB && !Object.hasOwn(KPI_TABS, x))) notes.push(`The KPI tab "${t}" is not in KPI_TABS, so it was not opened`)
    const all = await rec.answers()
    problems.push(...all.problems, ...judgeWidgetScope(all.answers.map((a) => a.url), read.cityId))
    return { problems: [...new Set(problems)], notes: [...new Set(notes)], widgets }
  } finally {
    rec.stop()
  }
}

const buttonTexts = async (section) => (await section.locator('.eco-section-header button').allInnerTexts()).map((x) => x.trim())

/**
 * Uses the warehouse filter, then the month or year picker, of every widget that has one. The widget's next request must ask for
 * what was chosen and its table must show that answer. Every filter of a kind is set before waiting once, so the run stays short.
 * Returns {problems, notes, used}. Not used: the date-range pickers and the search boxes.
 */
export async function checkDashboardFilters(s, { city } = {}) {
  const rec = recordWidgets(s)
  const problems = []
  const notes = []
  const used = []
  try {
    const { sections } = await openDashboard(s, rec, city)
    const placed = placeSections(sections)
    // what is wrong before any filter is used is dashboard-widgets-match-api's finding, not a filter's: one bug, one report
    const loaded = await rec.answers()
    const before = new Set(judgeSections(sections, loaded.answers, loaded.asked).problems)
    const at = (i) => s.page.locator('.eco-section').nth(i)
    const judge = async (chosen, from) => {
      const now = placeSections((await rec.settle()).sections)
      const { asked, problems: failed } = await rec.answers(from)
      problems.push(...failed)
      for (const c of chosen) {
        const r = judgeFilterRequest(c, asked)
        problems.push(...r.problems)
        used.push(`${c.label}: ${c.chose}`)
        // judged as the whole page, so a repeated title keeps its place, then narrowed to this widget
        if (r.answers.length) problems.push(...judgeSections(now.map((x) => (x.source === c.source ? x : { ...x, tables: [], pills: [] })), r.answers).problems.filter((p) => p.startsWith(`${c.label}: `) && !before.has(p)))
      }
    }

    let from = rec.count()
    let chosen = []
    for (const [i, { label, source }] of placed.entries()) {
      if (!source || !(await buttonTexts(at(i))).includes('Select warehouse')) continue
      await at(i).getByRole('button', { name: 'Select warehouse', exact: true }).click()
      const options = at(i).getByRole('option')
      await options.first().waitFor({ timeout: 10000 })
      const names = (await options.allInnerTexts()).map((x) => x.trim())
      if (names.length < 2) { notes.push(`${city ?? 'This city'} has one warehouse (${names[0]}), so the warehouse filter cannot change anything and was not checked: choose a city with two or more`); break }
      await options.first().click()
      chosen.push({ label, source, chose: `warehouse ${names[0]}`, fits: (q) => (q.get('warehouseIds') ?? q.get('warehouseId') ?? '').split(',').filter(Boolean).length === 1 })
    }
    if (chosen.length) await judge(chosen, from)
    const ids = new Set((await rec.answers(from)).answers.map((a) => new URL(a.url).searchParams.get('warehouseIds')).filter(Boolean))
    if (chosen.length && ids.size > 1) problems.push(`The same warehouse was chosen on every widget, but their requests name ${ids.size} different ones`)
    await s.page.mouse.click(2, 2) // closes a list left open

    from = rec.count()
    chosen = []
    for (const [i, { label, source }] of placed.entries()) {
      const texts = await buttonTexts(at(i))
      const n = texts.findIndex((x) => previousPeriod(x))
      if (!source || n < 0) continue
      if (!answersFrom(loaded.asked, source).length) { notes.push(`${label}: did not ask its API when the page loaded (for example no survey, or no warehouse in this city), so its month or year filter was not tried`); continue }
      const to = previousPeriod(texts[n])
      await at(i).locator('.eco-section-header button').nth(n).click()
      const panel = s.page.getByRole('dialog').last()
      await panel.waitFor({ timeout: 10000 })
      const item = panel.getByRole('button', { name: to.pick, exact: true })
      if (to.otherYear || !(await item.count())) await panel.locator('[aria-label^="Previous year"]').click()
      await item.click()
      await panel.waitFor({ state: 'hidden', timeout: 10000 })
      chosen.push({ label, source, chose: to.month ? `${to.pick} ${to.year}` : to.pick, fits: (q) => Number(q.get('year')) === to.year && (to.month === null || Number(q.get('month')) === to.month) })
    }
    if (chosen.length) await judge(chosen, from)
    return { problems: [...new Set(problems)], notes, used }
  } finally {
    rec.stop()
  }
}

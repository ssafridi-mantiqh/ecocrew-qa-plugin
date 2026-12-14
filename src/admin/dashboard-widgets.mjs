/**
 * Every dashboard widget against the API answer the page itself loaded: rows, columns, Total rows, summary pills and the city
 * scoping of each request. No per-widget mapping: a column is tied to the API field that equals it in every row, so a new widget
 * is checked without code changes. Read-only.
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

/** The parts of a cell: "2/0" is two numbers (the cancelled-orders cells), anything else one or none. */
export const cellParts = (text) => (/^\s*\d+\s*\/\s*\d+\s*$/.test(String(text)) ? String(text).split('/').map(cellNumber) : [cellNumber(text)])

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

/** Summary pills and KPI cards ("Total B2C orders : 7"): each number must be somewhere in the answers. */
export function judgeFigures(figures, answers) {
  const all = answers.flatMap((a) => numbersIn(a.body))
  const problems = []
  for (const { title, text } of figures) {
    const n = cellNumber(String(text).split(/[:\n]/).pop())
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
  const loading = document.querySelectorAll('.eco-section [class*="animate-pulse"], .eco-kpi-skeleton').length
  return { sections, kpis, loading, cityId: localStorage.getItem('selectedCityId') }
}

const WIDGET_API = (url) => /\/analysis\/|\/pickup-executive\/monthly-report/.test(url)

/**
 * Loads the dashboard for `city`, waits until its widget requests have stopped (quiet for `quietMs`, at most `timeoutMs`) and
 * compares every widget with the last answer to each request. Returns {problems, notes, widgets}. Timing comes from the page's
 * own requests, not fixed sleeps, so a slow or headless cloud browser waits as long as it needs.
 */
export async function checkDashboardWidgets(s, { city, quietMs = 5000, timeoutMs = 90000 } = {}) {
  const responses = []
  let lastAt = Date.now()
  const pending = []
  const onResponse = (r) => {
    if (r.request().method() !== 'GET' || !WIDGET_API(r.url())) return
    lastAt = Date.now()
    // reserve the slot on arrival: a slow body from before a city switch must not land after the newer answer
    const slot = { url: r.url(), body: undefined }
    responses.push(slot)
    pending.push(r.json().then((body) => { slot.body = body }, () => {}))
  }
  s.page.on('response', onResponse)
  try {
    await s.goto('/dashboard')
    if (city) await s.ensureCity(city)
    const end = Date.now() + timeoutMs
    let read
    for (;;) {
      await s.page.waitForTimeout(1000)
      read = await s.page.evaluate(READ_WIDGETS)
      if ((Date.now() - lastAt >= quietMs && !read.loading && responses.length) || Date.now() > end) break
    }
    await Promise.all(pending)
    if (!responses.length) throw new Error('The dashboard made no widget API requests (it may not have loaded)')
    // newest answer per request first, then drop unreadable bodies, so an older city's answer never stands in for one
    const answers = lastPerRequest(responses).filter((r) => r.body !== undefined)
    const problems = [...judgeWidgetScope(answers.map((a) => a.url), read.cityId)]
    const notes = []
    const widgets = []
    const figures = read.kpis.map((t) => ({ title: 'KPI card', text: t }))
    for (const sec of read.sections) {
      figures.push(...sec.pills.map((t) => ({ title: sec.title, text: t })))
      for (const table of sec.tables) {
        const r = judgeWidget({ title: sec.title, table }, answers)
        problems.push(...r.problems)
        notes.push(...r.notes)
        widgets.push({ title: sec.title, rows: table.rows.length, source: r.source })
      }
    }
    problems.push(...judgeFigures(figures, answers))
    const monthName = new Date().toLocaleString('en-US', { month: 'long' })
    notes.push(...crossWidgetNotes(answers, monthName))
    return { problems: [...new Set(problems)], notes: [...new Set(notes)], widgets }
  } finally {
    s.page.off('response', onResponse)
  }
}

/** Pure parsers for text and hierarchy captured from the apps and the admin panel. */

export const STATUS = Object.freeze({
  PLACED: 'Order placed',
  ASSIGNED: 'Order assigned to pickup executive',
  ARRIVED: 'Arrived at location',
  CLOSED: 'Order closed by pickup executive',
  REACHED: 'Pickup reached at warehouse',
  UNLOADED: 'Warehouse manager unloaded order'
})

const clean = (s) => s.replace(/[ \t]+/g, ' ').replace(/\s+/g, ' ').trim()
const num = (s) => {
  const n = Number(String(s).replace(/[₹,\s]/g, ''))
  return Number.isNaN(n) ? NaN : n
}

function boundsOf(attributes) {
  const m = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(attributes?.bounds ?? '')
  return m ? { x1: +m[1], y1: +m[2], x2: +m[3], y2: +m[4] } : null
}

/** Finds four single-digit text elements on one row of a Maestro hierarchy and joins them left to right. */
export function extractOtpFromHierarchy(root) {
  const digits = []
  const walk = (node) => {
    const a = node?.attributes ?? {}
    const b = boundsOf(a)
    if (b && typeof a.text === 'string' && /^\d$/.test(a.text)) {
      digits.push({ d: a.text, x: b.x1, y: (b.y1 + b.y2) / 2 })
    }
    for (const c of node?.children ?? []) walk(c)
  }
  walk(root)
  const rows = new Map()
  for (const d of digits) {
    const key = Math.round(d.y / 20)
    if (!rows.has(key)) rows.set(key, [])
    rows.get(key).push(d)
  }
  for (const row of rows.values()) {
    if (row.length === 4) return row.sort((p, q) => p.x - q.x).map((p) => p.d).join('')
  }
  return null
}

/** Reads the money and materials from the OCC page text (newlines already turned into " | "). */
export function parseOcc(raw) {
  const text = raw.replace(/ /g, ' ')
  const after = (label) => {
    const m = new RegExp(`${label}\\s*\\|\\s*([^|]*)`).exec(text)
    return m ? m[1].trim() : null
  }
  const materials = []
  const block = /Order Materials[^|]*\|([\s\S]*?)\|\s*Customer & Feedback/.exec(text)
  if (block) {
    for (const row of block[1].split('|')) {
      const cells = row.split('\t').map((c) => c.trim()).filter(Boolean)
      if (cells.length >= 5 && /^\d+$/.test(cells[0])) {
        materials.push({ category: cells[1], material: cells[2], qty: num(cells[3]), total: num(cells[4]) })
      }
    }
  }
  return {
    materials,
    paymentMode: after('Payment mode'),
    pickupValue: num(after('Pickup value')),
    pickupCharges: num(after('Pickup charges')),
    amountReceived: num(after('Amount received'))
  }
}

/** Turns the warehouse Stock Summary table rows into numbers: in-house kg and total value per category. */
export function parseStock(s) {
  const categories = {}
  for (const cells of s.rows) {
    const c = cells.map(clean)
    const i = c.findIndex((x) => /^[A-Za-z]/.test(x))
    if (i === -1) continue
    const value = num(c[c.length - 1])
    categories[c[i]] = { kg: num(c[i + 1]), value }
  }
  return { total: num(s.total), categories }
}

const r2 = (n) => Math.round(n * 100) / 100

/** Difference between two parseStock results; unchanged categories are left out. */
export function stockDelta(before, after) {
  const categories = {}
  const names = new Set([...Object.keys(before.categories), ...Object.keys(after.categories)])
  for (const name of names) {
    const b = before.categories[name] ?? { kg: 0, value: 0 }
    const a = after.categories[name] ?? { kg: 0, value: 0 }
    const kg = r2(a.kg - b.kg)
    const value = r2(a.value - b.value)
    if (kg !== 0 || value !== 0) categories[name] = { kg, value }
  }
  return { categories, total: r2(after.total - before.total) }
}

const KNOWN_STATUSES = Object.values(STATUS).sort((a, b) => b.length - a.length)

/** Splits one admin list row (innerText of a table row) into customer, mobile, date, executive and status. */
export function parseListRow(row) {
  const t = clean(row).replace(/\s+View$/, '')
  const mobile = /\b(\d{10})\b/.exec(t)
  const date = /\b(\d{4}-\d{2}-\d{2})\b/.exec(t)
  const customer = mobile ? t.slice(0, mobile.index).replace(/^\d+\s+/, '').trim() : ''
  let executive = null
  if (date) {
    const rest = t.slice(date.index + date[1].length).replace(/^\s*(today|Tomorrow)\b/i, '')
    const m = /^\s*([A-Za-z][A-Za-z .'-]*?)\s+\d{10}\b/.exec(rest)
    if (m) executive = m[1].trim()
  }
  const known = KNOWN_STATUSES.find((s) => t.endsWith(s))
  const status = known ?? t.split(' ').slice(-4).join(' ')
  return { customer, mobile: mobile ? mobile[1] : '', date: date ? date[1] : '', executive, status }
}

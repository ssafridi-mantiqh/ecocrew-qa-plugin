/**
 * Input kinds for chain `inputs:`. Each kind checks what a tester types and says where its live choices come from (a record kind
 * offers the records the admin shows now; a typed kind only checks the shape). Pure: no browser here (live readers are in choices.mjs).
 */

const text = (v) => String(v ?? '').trim()
const ok = (value) => ({ value })
const bad = (error) => ({ error })

const nonEmpty = (what) => (raw) => (text(raw) ? ok(text(raw)) : bad(`type a ${what}`))

function number(raw, { positive = false, integer = false } = {}) {
  const t = text(raw)
  if (!/^-?\d+(\.\d+)?$/.test(t)) return bad('type a number, for example 12 or 2.5')
  const n = Number(t)
  if (positive && n <= 0) return bad('type a number above 0')
  if (integer && !Number.isInteger(n)) return bad('type a whole number')
  return ok(n)
}

function isoDate(raw) {
  const t = text(raw)
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t)
  if (!m) return bad('type a date as YYYY-MM-DD, for example 2026-12-20')
  const d = new Date(`${t}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t) return bad(`${t} is not a real date`)
  return ok(t)
}

/** A 10-digit Indian mobile; a +91 or 0 prefix and spaces are dropped. */
function mobile(raw) {
  const digits = text(raw).replace(/[\s-]/g, '').replace(/^(\+91|91(?=\d{10}$)|0(?=\d{10}$))/, '')
  return /^[6-9]\d{9}$/.test(digits) ? ok(digits) : bad('type a 10-digit mobile number')
}

/** Comma-separated admin paths, each starting with "/". Empty means "use the default" and is handled before a kind is asked. */
function paths(raw) {
  const list = (Array.isArray(raw) ? raw : text(raw).split(',')).map(text).filter(Boolean)
  if (!list.length) return bad('type one or more page paths separated by commas, for example /dashboard,/users')
  const wrong = list.filter((p) => !p.startsWith('/'))
  return wrong.length ? bad(`a page path starts with "/": ${wrong.join(', ')}`) : ok(list)
}

/**
 * kind -> { about, check(raw) -> {value}|{error}, live?: the choices reader in choices.mjs, strict?: a typed value must be one of the
 * live choices when they were read, masked?: personal data shown only as its last digits in reports }.
 */
export const INPUT_KINDS = Object.freeze({
  city: { about: 'a city from the header city selector', check: nonEmpty('city name'), live: 'city', strict: true },
  group: { about: 'a service group (Master directory > Groups / Pincodes)', check: nonEmpty('group name'), live: 'group' },
  warehouse: { about: 'a warehouse area name', check: nonEmpty('warehouse name') },
  role: { about: 'an admin role (Admin users > Roles)', check: nonEmpty('role name'), live: 'role', strict: true },
  executive: { about: 'a pickup executive, by mobile', check: mobile, live: 'executive', strict: true, masked: true },
  'order-id': { about: 'a B2C pickup order id', check: (raw) => (/^[A-Za-z0-9_-]{1,64}$/.test(text(raw)) ? ok(text(raw)) : bad('type the order id as it appears in the order link')), live: 'order', strict: true },
  mobile: { about: 'a 10-digit mobile number', check: mobile, masked: true },
  material: { about: 'a rate card material name', check: nonEmpty('material name') },
  weight: { about: 'a weight in kg', check: (raw) => number(raw, { positive: true }) },
  date: { about: 'a date (YYYY-MM-DD)', check: isoDate },
  slot: { about: 'a time slot label, for example Evening Slot', check: nonEmpty('slot label') },
  'executive-comment': { about: 'an executive comment from Master directory > Executive comments', check: nonEmpty('comment') },
  'payment-mode': { about: 'a payment mode name', check: nonEmpty('payment mode') },
  number: { about: 'a number', check: (raw) => number(raw) },
  text: { about: 'free text', check: nonEmpty('value') },
  paths: { about: 'admin page paths, comma-separated', check: paths }
})

export const KIND_NAMES = Object.keys(INPUT_KINDS)

/** Filters an input may set, by kind. `not: <input id>` (any kind) leaves out the value another input of this run holds. */
export const KIND_FILTERS = Object.freeze({ 'order-id': ['status'] })
export const ORDER_STATUSES = ['Ongoing', 'Completed', 'Cancelled']

/** A typed value checked against its kind, and against the live choices when the kind is strict and they were read. */
export function checkValue(kind, raw, choices = null) {
  const k = INPUT_KINDS[kind]
  if (!k) return bad(`unknown input kind "${kind}"`)
  const got = k.check(raw)
  if (got.error || !k.strict || !Array.isArray(choices) || !choices.length) return got
  const wanted = String(got.value).toLowerCase()
  const hit = choices.find((c) => String(c.value).toLowerCase() === wanted)
  return hit ? ok(hit.value) : bad(`"${got.value}" is not one of the ${choices.length} the admin lists now`)
}

/** How an input value may be shown in a report or a bugs sheet: mobiles keep their last 4 digits only. */
export function displayValue(kind, value) {
  if (Array.isArray(value)) return value.join(', ')
  if (INPUT_KINDS[kind]?.masked) {
    const s = String(value ?? '')
    return s.length > 4 ? `${'x'.repeat(s.length - 4)}${s.slice(-4)}` : 'xxxx'
  }
  return String(value ?? '')
}

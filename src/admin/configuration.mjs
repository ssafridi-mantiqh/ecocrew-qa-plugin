/**
 * Master directory > Configuration (/eco-points/configuration/all, per city). These values drive the apps (AGENTS.md principle 2):
 * pickup charge slabs, app_version (forced update), payout percentage, tips, cashback, referral reward. Read-only.
 */
import { NotApplicable } from '../not-applicable.mjs'
import { capturePageApi, readTableRows } from './pageapi.mjs'

const clean = (v) => String(v ?? '').trim()
const isNum = (v) => v !== null && v !== '' && Number.isFinite(Number(v))

/** Charge slabs [{from, to, charge}]: start at 0, each next from = previous to + 1, to 0 means open-ended (last only), charges >= 0. */
export function judgeChargeSlabs(name, slabs) {
  const problems = []
  if (!Array.isArray(slabs) || !slabs.length) return [`${name}: has no charge slabs`]
  if (Number(slabs[0].from) !== 0) problems.push(`${name}: the first slab starts at ${slabs[0].from}, not 0`)
  slabs.forEach((s, i) => {
    const n = i + 1
    if (!isNum(s.charge) || Number(s.charge) < 0) problems.push(`${name}: slab ${n} has a negative charge (${s.charge})`)
    if (Number(s.to) === 0) { if (i < slabs.length - 1) problems.push(`${name}: slab ${n} is open-ended (to 0) but is not the last slab`) }
    else if (Number(s.to) < Number(s.from)) problems.push(`${name}: slab ${n} ends (${s.to}) before it starts (${s.from})`)
    const prev = slabs[i - 1]
    if (prev && Number(prev.to) !== 0 && Number(s.from) !== Number(prev.to) + 1) problems.push(`${name}: slab ${n} starts at ${s.from} but the previous ends at ${prev.to} (expected ${Number(prev.to) + 1})`)
  })
  return problems
}

/** Every entry by its configurationType: values the apps read must be well formed; names unique (case and spaces ignored). */
export function judgeConfigEntries(entries) {
  const problems = []
  const names = new Set()
  for (const c of entries) {
    const name = clean(c.name)
    const label = `Configuration "${name}"`
    const v = clean(c.rewardingEcoPoints)
    const t = c.configurationType
    if (t === 'b2c_pickup_charge' || t === 'b2b_pickup_charge') problems.push(...judgeChargeSlabs(label, c.cashback))
    else if (t === 'app_version') { if (c.status && !/^\d+\.\d+\.\d+$/.test(v)) problems.push(`${label} is active with version "${v}" (expected x.y.z)`) }
    else if (t === 'payout_charge_percentage') { if (!isNum(v) || Number(v) < 0 || Number(v) > 100) problems.push(`${label} is a percentage of ${v} (expected 0 to 100)`) }
    else if (['tip_value', 'cashback', 'referral'].includes(t) && c.cashback && typeof c.cashback === 'object') {
      for (const [k, x] of Object.entries(c.cashback)) if (!isNum(x) || Number(x) < 0) problems.push(`${label} has a non-numeric or negative value for "${k}" (${x})`)
    }
    // the popups (eco_store_buy_now_popup, home_page_popup, ...) carry text, not numbers; other types are plain point values
    if (['default', 'feedback', 'center', 'referral'].includes(t) && !/^\d+$/.test(v)) problems.push(`${label} has points ${v} (expected a whole number, 0 or more)`)
    const key = name.toLowerCase().replace(/\s+/g, ' ')
    if (names.has(key)) problems.push(`Configuration name "${name}" is used twice`)
    names.add(key)
  }
  return problems
}

/** Table rows ([Sl, Name, Value, Status, Visibility, Actions]) against the API page they came from. */
export function judgeConfigTable(apiRows, uiRows) {
  const problems = uiRows.length === apiRows.length ? [] : [`The Configuration table shows ${uiRows.length} rows but the API page has ${apiRows.length}`]
  const byName = new Map(uiRows.map((r) => [r[1], r]))
  for (const c of apiRows) {
    const row = byName.get(clean(c.name))
    const label = `Configuration "${clean(c.name)}"`
    if (!row) { problems.push(`${label} is in the API page but not in the table`); continue }
    if (row[2] !== clean(c.rewardingEcoPoints)) problems.push(`${label}: the table shows value "${row[2]}" but the API has "${clean(c.rewardingEcoPoints)}"`)
    if ((row[3] === 'Active') !== Boolean(c.status)) problems.push(`${label}: the table shows ${row[3]} but the API status is ${c.status ? 'on' : 'off'}`)
    if ((row[4] === 'ON') !== Boolean(c.status)) problems.push(`${label}: the table shows visibility ${row[4]} but the API status is ${c.status ? 'on' : 'off'}`)
  }
  return problems
}

/** Configuration for the city: every entry from the API (one large page) judged, and the first page against the table. */
export async function checkConfiguration(s, { city } = {}) {
  if (city) { await s.goto('/master-directory/configuration'); await s.ensureCity(city) }
  const { cfg } = await capturePageApi(s, { cfg: (u) => u.includes('/eco-points/configuration/all') }, () => s.goto('/master-directory/configuration'))
  const all = (await cfg.refetch({ params: { page: 1, limit: 1000 } })).result ?? []
  if (!all.length) throw new NotApplicable(`No configuration entries for ${city || 'the selected city'}`)
  // the table starts with an empty measure row; only rows with a name count
  const ui = (await readTableRows(s, { minCells: 6 })).filter((r) => r[1])
  // the API ignores limit and returns every entry; the table pages them itself (10 a page), so compare the first page
  const pageSize = Number(new URL(cfg.url).searchParams.get('limit')) || 10
  return [...judgeConfigEntries(all), ...judgeConfigTable((cfg.body.result ?? []).slice(0, pageSize), ui)]
}

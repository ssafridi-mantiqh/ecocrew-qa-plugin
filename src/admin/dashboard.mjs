/** The admin dashboard's B2C figures (read from the page text; the dashboard APIs are slow, so we poll). */
import { pollUntil } from '../wait.mjs'

const num = (s) => Number(String(s).replace(/,/g, ''))

/** {recentOrders, recentValue, yearOrders, yearValue} from the B2C cards. Throws while the figures are not there yet. */
export function parseDashboardTotals(text) {
  const recent = /Total B2C orders\s*:\s*([\d,]+)\s*\|\s*Total orders value\s*:\s*₹\s*([\d,.]+)/.exec(text)
  const year = /Total\s+([\d,]+)\s+₹\s*([\d,.]+)/.exec(text)
  // a city with no orders in the year shows "No data" in the monthly B2C card instead of a Total row
  const yearEmpty = /Monthly Order details\s*\|\s*B2C\s*\|\s*Refresh\s*\|\s*Select warehouse\s*\|\s*\d{4}\s*\|\s*Export\s*\|\s*No data/.test(text)
  if (!recent || (!year && !yearEmpty)) throw new Error('The dashboard has not finished loading (no B2C totals on the page)')
  return { recentOrders: num(recent[1]), recentValue: num(recent[2]), yearOrders: year ? num(year[1]) : 0, yearValue: year ? num(year[2]) : 0 }
}

function DASHBOARD_TEXT() { return (document.querySelector('main') || document.body).innerText.replace(/\n+/g, ' | ') }

/**
 * Opens the dashboard for a city and returns its B2C totals once they have loaded AND stopped changing: the cards
 * fill in one after another (OBSERVED: a first read showed 455 orders for the year, the settled page 26,882).
 */
export async function readDashboardTotals(s, { city, timeoutMs = 90000, intervalMs = 3000, stableReads = 3 }) {
  await s.goto('/dashboard')
  await s.ensureCity(city)
  let last = null
  let same = 0
  return pollUntil(async () => {
    let now = null
    try { now = parseDashboardTotals(await s.page.evaluate(DASHBOARD_TEXT)) } catch { /* not there yet */ }
    if (!now) { last = null; same = 0; return null }
    same = last && JSON.stringify(last) === JSON.stringify(now) ? same + 1 : 1
    last = now
    return same >= stableReads ? now : null
  }, { timeoutMs, intervalMs, what: `the ${city} dashboard totals to settle` })
}

/**
 * Sections only a full dashboard (dashboard_all) shows; a franchise one (dashboard_franchise) hides them.
 * From web-admin cmpDashboard/Dashboard.tsx: UpperKpis (its tab bar ends in Area-wise analysis), MonthlyNewUsers, OfferAnalysis.
 * Not the KPI card titles: they render only under the Users tab (OBSERVED 2026-12-07: the page opens on another tab).
 */
export const HQ_ONLY_SECTIONS = ['Area-wise analysis', 'Monthly New Users', 'Cashback referral']

/** 'all' | 'franchise' | 'none' from the role tree's granted names (Dashboard > All / Franchise), as the admin decides it. */
export function dashboardAccessOf(granted) {
  if (granted.includes('All')) return 'all'
  if (granted.includes('Franchise')) return 'franchise'
  return granted.includes('Dashboard') ? 'all' : 'none' // legacy roles carry only "dashboard"
}

/** Problems with the dashboard text for this access level: HQ sections where they should (not) be, shared figures missing. */
export function judgeDashboardSections({ access, text }) {
  const problems = []
  try { parseDashboardTotals(text) } catch { problems.push('The shared B2C figures (Recent Performance) are not on the dashboard') }
  for (const s of HQ_ONLY_SECTIONS) {
    const shown = text.includes(s)
    if (access === 'all' && !shown) problems.push(`"${s}" is missing from a full (dashboard_all) dashboard`)
    if (access === 'franchise' && shown) problems.push(`"${s}" is shown to a franchise dashboard (HQ only)`)
  }
  return problems
}

/** Opens the dashboard as this session, waits for the shared figures, and judges it against `access`. */
export async function checkDashboardSections(s, { access, city, timeoutMs = 90000 }) {
  await s.goto('/dashboard')
  if (city) await s.ensureCity(city)
  const text = await pollUntil(async () => {
    const t = await s.page.evaluate(DASHBOARD_TEXT)
    try { parseDashboardTotals(t); return t } catch { return null }
  }, { timeoutMs, intervalMs: 3000, what: 'the dashboard to load' }).catch(async () => s.page.evaluate(DASHBOARD_TEXT))
  return judgeDashboardSections({ access, text })
}

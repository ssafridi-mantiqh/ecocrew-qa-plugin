/** The admin dashboard's B2C figures (read from the page text; the dashboard APIs are slow, so we poll). */
import { pollUntil } from '../wait.mjs'

const num = (s) => Number(String(s).replace(/,/g, ''))

/** {recentOrders, recentValue, yearOrders, yearValue} from the B2C cards. Throws while the figures are not there yet. */
export function parseDashboardTotals(text) {
  const recent = /Total B2C orders\s*:\s*([\d,]+)\s*\|\s*Total orders value\s*:\s*₹\s*([\d,.]+)/.exec(text)
  const year = /Total\s+([\d,]+)\s+₹\s*([\d,.]+)/.exec(text)
  if (!recent || !year) throw new Error('The dashboard has not finished loading (no B2C totals on the page)')
  return { recentOrders: num(recent[1]), recentValue: num(recent[2]), yearOrders: num(year[1]), yearValue: num(year[2]) }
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

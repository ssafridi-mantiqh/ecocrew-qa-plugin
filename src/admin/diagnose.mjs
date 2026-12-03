/**
 * `ecocrew-qa diagnose --order <id> | --phone <mobile>`: read-only triage. Searches every order list (B2C and B2B, ongoing, completed,
 * cancelled) for the term and says where it lives, so a reported issue starts with facts instead of clicking through the admin.
 */
import { countDataRows, hasSettledRows } from './scenarios.mjs'

export const LIST_PAGES = [
  { kind: 'B2C', status: 'Ongoing', path: '/pickup-schedule/list-pickup-schedule/Ongoing' },
  { kind: 'B2C', status: 'Completed', path: '/pickup-schedule/list-pickup-schedule/Completed' },
  { kind: 'B2C', status: 'Cancelled', path: '/pickup-schedule/list-pickup-schedule/Cancelled' },
  { kind: 'B2B', status: 'Ongoing', path: '/business-pickup-schedule/b2b-list-pickup-schedule/Ongoing' },
  { kind: 'B2B', status: 'Completed', path: '/business-pickup-schedule/b2b-list-pickup-schedule/Completed' },
  { kind: 'B2B', status: 'Cancelled', path: '/business-pickup-schedule/b2b-list-pickup-schedule/Cancelled' }
]

export function parseTerm(argv) {
  const flag = (f) => (argv.includes(f) ? String(argv[argv.indexOf(f) + 1] ?? '').trim() : null)
  const phone = flag('--phone')
  const order = flag('--order')
  if (phone !== null && phone !== '') {
    if (!/^\d{10}$/.test(phone)) throw new Error('--phone needs a 10-digit mobile number')
    return { kind: 'phone', term: phone }
  }
  if (order) return { kind: 'order', term: order }
  throw new Error('Usage: ecocrew-qa diagnose --order <id> or --phone <mobile> [--all-cities]')
}

/** Rows that are real matches (empty-state rows do not count). */
export function classifySearch(texts, settled) {
  if (!settled) return { found: 0, rows: [], unsettled: true }
  const rows = texts.filter((t) => countDataRows([t]) > 0)
  return { found: rows.length, rows }
}

export function summarizeFindings({ kind, term }, results) {
  const out = [`Searched for ${kind === 'phone' ? 'mobile' : 'order'} ${term}:`]
  const hits = []
  for (const r of results) {
    const where = `${r.city} ${r.kind} ${r.status}`
    if (r.unsettled) out.push(`  ${where}: could not be read (the list never settled)`)
    else if (r.found) {
      hits.push(where)
      out.push(`  ${where}: ${r.found} match${r.found === 1 ? '' : 'es'}`)
      for (const row of r.rows.slice(0, 5)) out.push(`    ${row}`)
    } else out.push(`  ${where}: no match`)
  }
  out.push(hits.length ? `Found in: ${hits.join('; ')}` : 'Not found in any list searched. It may belong to another city (try --all-cities), or the number or id is not the one stored on the order.')
  return out
}

const SEARCH_BOX = 'main input[placeholder*="earch" i], main input[type="search"]:not([id*="rc_select"])'
const ROWS = () => [...document.querySelectorAll('main tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)')].map((r) => r.innerText.replace(/\s+/g, ' ').trim())

async function settle(page, timeoutMs = 40000, stable = 3) {
  let last = null
  let same = 0
  for (let w = 0; w < timeoutMs; w += 1000) {
    const now = await page.evaluate(ROWS)
    if (hasSettledRows(now)) { const k = JSON.stringify(now); same = k === last ? same + 1 : 1; last = k; if (same >= stable) return now } else { last = null; same = 0 }
    await page.waitForTimeout(1000)
  }
  return null
}

/** Searches one city's lists. The header city is selected first. Read-only. */
export async function searchCity(s, city, { term }, log = () => {}) {
  const results = []
  for (const page of LIST_PAGES) {
    const result = { city, kind: page.kind, status: page.status, found: 0, rows: [] }
    try {
      await s.goto(page.path)
      if (city) await s.ensureCity(city)
      const box = s.page.locator(SEARCH_BOX)
      if ((await box.count()) !== 1) { result.unsettled = true; results.push(result); continue }
      await settle(s.page)
      await box.first().fill(term)
      await s.page.keyboard.press('Enter')
      await s.page.waitForTimeout(2000)
      const texts = await settle(s.page)
      Object.assign(result, classifySearch(texts ?? [], texts !== null))
    } catch (err) {
      result.unsettled = true
      log(`  ${city} ${page.kind} ${page.status}: ${String(err.message).slice(0, 60)}`)
    }
    results.push(result)
  }
  return results
}

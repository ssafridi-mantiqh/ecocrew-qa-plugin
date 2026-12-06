/** Master directory > City: the list of cities and its agreement with the header city selector. Read-only. */

function CITY_ROWS() {
  return [...document.querySelectorAll('main tbody tr.ant-table-row')].map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))
}
function CLICK_NEXT() {
  const next = document.querySelector('.ant-pagination-next:not(.ant-pagination-disabled)')
  if (!next) return false
  next.click()
  return true
}

/** Every row of the City list (all pages) as {city, state}. Columns seen 2026-12-06: Sl No., City, State, Action. */
export async function readCityList(s) {
  await s.goto('/master-directory/city')
  await s.page.waitForSelector('main tbody tr.ant-table-row', { timeout: 30000 })
  await s.page.waitForTimeout(1500)
  const out = []
  for (let pages = 0; pages < 30; pages++) {
    out.push(...(await s.page.evaluate(CITY_ROWS)).map((c) => ({ city: c[1] ?? '', state: c[2] ?? '' })))
    if (!(await s.page.evaluate(CLICK_NEXT))) break
    await s.page.waitForTimeout(1500)
  }
  return out
}

/** Problems inside the list itself: a blank city or state, a repeated city, or the configured city missing. Empty when it is sound. */
export function judgeCityList(rows, configured) {
  const problems = []
  rows.forEach((r, i) => {
    if (!r.city.trim()) problems.push(`Row ${i + 1} has no city name`)
    if (!r.state.trim()) problems.push(`${r.city || `Row ${i + 1}`} has no state`)
  })
  const seen = new Set()
  for (const r of rows) {
    const k = r.city.trim().toLowerCase()
    if (k && seen.has(k)) problems.push(`${r.city} is listed more than once`)
    seen.add(k)
  }
  if (configured && !seen.has(String(configured).trim().toLowerCase())) problems.push(`The configured city "${configured}" is not in the City list`)
  return problems
}

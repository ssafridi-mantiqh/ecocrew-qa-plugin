/** Rate card pages: categories (with a visibility switch) and, per category, materials with price and visibility. */

/** Rows are {text: "1 Papers 11 11 View materials OFF", href}. */
export function parseCategoryRows(rows) {
  return rows
    .map((r) => {
      const m = /^\d+\s+(.+?)\s+\d+\s+\d+\s+View materials\s+(ON|OFF)$/.exec(r.text)
      return m ? { name: m[1], visible: m[2] === 'ON', href: r.href ?? null } : null
    })
    .filter(Boolean)
}

/** Rows are cell arrays: [sl, name, "₹ 12.00", "ON", unit, "", "View"]. The empty spacer row is ignored. */
export function parseMaterialRows(rows) {
  return rows
    .filter((c) => c[1])
    .map((c) => ({ name: c[1], price: Number(String(c[2]).replace(/[^\d.]/g, '')), unit: c[4], visible: c[3] === 'ON' }))
}

const CATEGORY_ROWS = () => [...document.querySelectorAll('main tbody tr')]
  .map((r) => ({ text: r.innerText.replace(/\s+/g, ' ').trim(), href: r.querySelector('a[href*="list-rate-card-materials"]')?.getAttribute('href') ?? null }))
  .filter((r) => r.text)
const MATERIAL_ROWS = () => [...document.querySelectorAll('main tbody tr')]
  .map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))
  .filter((c) => c.length > 3)

/**
 * The items an executive can be offered: visible materials of visible categories, plus the visible category names.
 * A hidden category (for example Papers) is never opened: its items are not on sale.
 */
export async function readRateCard(s, { city }) {
  await s.goto('/master-directory/rate-card/list-rate-card')
  await s.ensureCity(city)
  await s.page.waitForSelector('a[href*="list-rate-card-materials"]', { timeout: 30000 })
  await s.page.waitForTimeout(2000)
  const categories = parseCategoryRows(await s.page.evaluate(CATEGORY_ROWS))
  const items = []
  for (const c of categories.filter((x) => x.visible && x.href)) {
    await s.goto(c.href)
    await s.page.waitForTimeout(3000)
    for (const m of parseMaterialRows(await s.page.evaluate(MATERIAL_ROWS))) if (m.visible) items.push(m.name)
  }
  return { items, categories: categories.filter((c) => c.visible).map((c) => c.name) }
}

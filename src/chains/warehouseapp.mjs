/** Pure helpers for the Warehouse App's Stock Summary screen. */

const num = (s) => {
  const n = Number(String(s).replace(/[₹,\s]/g, ''))
  return Number.isNaN(n) ? NaN : n
}

const textsOf = (root) => {
  const out = []
  const walk = (node) => {
    const t = node?.attributes?.text
    if (typeof t === 'string' && t.trim()) out.push(t.replace(/\s+/g, ' ').trim())
    for (const c of node?.children ?? []) walk(c)
  }
  walk(root)
  return out
}

/** The screen's texts in order -> {total, categories: {name: {kg, value}}}, the same shape as the admin's parsed stock. Throws when it is not that screen. */
export function parseWarehouseAppStock(root) {
  const t = textsOf(root)
  const i = t.findIndex((x) => /^Total Stock Summary/i.test(x))
  if (i === -1) throw new Error('The Warehouse App is not on the Stock Summary screen')
  const total = num(t.slice(i + 1).find((x) => /^₹/.test(x)))
  const h = t.findIndex((x) => x === 'Loaded Price')
  const cells = h === -1 ? [] : t.slice(h + 1)
  const categories = {}
  for (let k = 0; k + 2 < cells.length; k += 3) {
    if (/^(Orders|Progress|Profile)$/.test(cells[k])) break
    categories[cells[k]] = { kg: num(cells[k + 1]), value: num(cells[k + 2]) }
  }
  return { total, categories }
}

/** Problems when the Warehouse App's stock differs from the admin's for the same warehouse (kg and value per category, and the total). */
export function compareAppStockToAdmin(app, admin, tolerance = 0.01) {
  const problems = []
  const same = (a, b) => Math.abs(a - b) <= tolerance
  if (!same(app.total, admin.total)) problems.push(`Total stock is ₹${app.total} in the Warehouse App but ₹${admin.total} in the admin`)
  for (const name of new Set([...Object.keys(app.categories), ...Object.keys(admin.categories)])) {
    const a = app.categories[name]
    const d = admin.categories[name]
    if (!a) problems.push(`${name} is in the admin stock (${d.kg} kg, ₹${d.value}) but not in the Warehouse App`)
    else if (!d) problems.push(`${name} is in the Warehouse App stock (${a.kg} kg, ₹${a.value}) but not in the admin`)
    else {
      if (!same(a.kg, d.kg)) problems.push(`${name}: ${a.kg} kg in the Warehouse App but ${d.kg} kg in the admin`)
      if (!same(a.value, d.value)) problems.push(`${name}: ₹${a.value} in the Warehouse App but ₹${d.value} in the admin`)
    }
  }
  return problems
}

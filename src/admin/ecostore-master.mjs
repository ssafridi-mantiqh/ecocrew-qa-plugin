/**
 * Eco store master data (Master directory > Eco store: Categories, Brands, All products). Read-only: the edit form is opened and closed
 * with Escape, Save is never pressed.
 *
 * What the pages hold (OBSERVED 2026-12-04): a KPI strip (/ecostore/admin/ecostore/kpi), three paged lists (page size 10, API limit up to 500) at
 * /ecostore/admin (categories), /ecostore/admin/brands and /ecostore/admin/products, each answering {result, total, page}. The products search sends
 * `name=`, the Filter (Active/Inactive) sends `filter=active|inactive`. A product's edit button opens a form (#basic_name, #basic_originalPrice, ...);
 * a brand's View opens /eco-store/list-eco-products-brand/<id>.
 */
import { NotApplicable } from '../not-applicable.mjs'

const API_PAGE = 100
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()
const key = (v) => clean(v).toLowerCase()
const num = (v) => (v === null || v === undefined || clean(v) === '' ? NaN : Number(v))
const money = (v) => num(String(v ?? '').replace(/[₹,\s]/g, ''))

/** Problems in the three lists and the KPI strip. All inputs are API payloads: kpi {products, categories, brands}; categories/brands/products arrays. */
export function judgeEcoMaster({ kpi, categories, brands, products }) {
  const problems = []
  if (!Array.isArray(categories) || !Array.isArray(brands) || !Array.isArray(products)) return ['An Eco store list did not load']
  if (kpi) {
    if (num(kpi.products) !== products.length) problems.push(`The KPI says ${kpi.products} products but the product list holds ${products.length}`)
    if (num(kpi.categories) !== categories.length) problems.push(`The KPI says ${kpi.categories} categories but the category list holds ${categories.length}`)
    if (num(kpi.brands) !== brands.length) problems.push(`The KPI says ${kpi.brands} brands but the brand list holds ${brands.length}`)
  }
  for (const [role, list] of [['Category', categories], ['Brand', brands]]) {
    const seen = new Set()
    for (const r of list) {
      if (!clean(r?.name)) problems.push(`A ${role.toLowerCase()} has no name (id ${r?.id ?? '?'})`)
      else if (seen.has(key(r.name))) problems.push(`${role} "${clean(r.name)}" is listed more than once`)
      else seen.add(key(r.name))
      const count = num(r?.productscount)
      if (!Number.isInteger(count) || count < 0) problems.push(`${role} "${clean(r?.name)}" has an invalid product count (${r?.productscount})`)
    }
  }
  // each product belongs to one category and one brand: the counts shown on those lists must add up to the products
  const sum = (list) => list.reduce((t, r) => t + (Number.isInteger(num(r.productscount)) ? num(r.productscount) : 0), 0)
  if (sum(categories) !== products.length) problems.push(`Category product counts add up to ${sum(categories)} but there are ${products.length} products`)
  if (sum(brands) !== products.length) problems.push(`Brand product counts add up to ${sum(brands)} but there are ${products.length} products`)
  const catIds = new Set(categories.map((c) => c.id))
  const brandIds = new Set(brands.map((b) => b.id))
  const liveTwins = new Map()
  for (const p of products) {
    const label = clean(p?.name) ? `Product "${clean(p.name)}"` : `A product (id ${p?.id ?? '?'})`
    if (!clean(p?.name)) problems.push(`${label} has no name`)
    const original = num(p?.originalPrice)
    const discounted = num(p?.discountedPrice)
    if (!Number.isFinite(original) || original <= 0) problems.push(`${label}: price ${p?.originalPrice} is not a positive number`)
    if (!Number.isFinite(discounted) || discounted < 0) problems.push(`${label}: discounted price ${p?.discountedPrice} is not a valid number`)
    else if (Number.isFinite(original) && discounted > original) problems.push(`${label}: discounted price ${discounted} is higher than the price ${original}`)
    const points = num(p?.redeemableEcoPoints)
    if (!Number.isInteger(points) || points < 0) problems.push(`${label}: eco points ${p?.redeemableEcoPoints} is not a whole number from 0`)
    if (!catIds.has(p?.categoryId)) problems.push(`${label}: its category is not in the category list`)
    if (!brandIds.has(p?.brandId)) problems.push(`${label}: its brand is not in the brand list`)
    // two active products with one name and brand show twice in the User App (inactive twins are hidden, so they are fine)
    if (p?.active && clean(p?.name)) {
      const k = `${key(p.name)}|${p.brandId}`
      liveTwins.set(k, [...(liveTwins.get(k) ?? []), p])
    }
  }
  for (const twins of liveTwins.values()) if (twins.length > 1) problems.push(`Product "${clean(twins[0].name)}" is active ${twins.length} times for the same brand (prices ${twins.map((t) => t.originalPrice).join(', ')})`)
  return problems
}

/**
 * Problems in the narrowing of a list. `base.total` is the unfiltered total; search {term, total, items:[{name}]}; active/inactive {total}.
 * Search must return only names containing the term, never more than the whole list, and ignore case; Active + Inactive must add up to the total.
 */
export function judgeEcoNarrowing({ base, search, searchUpper, nomatch, active, inactive }) {
  const problems = []
  if (search.total > base.total) problems.push(`Searching "${search.term}" returned ${search.total}, more than the ${base.total} unfiltered`)
  if (search.total === 0) problems.push(`Searching "${search.term}" (a word taken from a listed name) found nothing`)
  const wrong = (search.items ?? []).filter((r) => !key(r.name).includes(key(search.term)))
  if (wrong.length) problems.push(`Searching "${search.term}" returned names without it: ${wrong.slice(0, 3).map((r) => clean(r.name)).join('; ')}`)
  if (searchUpper && searchUpper.total !== search.total) problems.push(`Searching "${search.term.toUpperCase()}" returned ${searchUpper.total} but "${search.term}" returned ${search.total}: search is case sensitive`)
  if (nomatch && nomatch.total !== 0) problems.push(`A search for a term that matches nothing returned ${nomatch.total} rows`)
  if (active && inactive) {
    if (active.total + inactive.total !== base.total) problems.push(`Active (${active.total}) + Inactive (${inactive.total}) is not the ${base.total} unfiltered`)
    if ((active.items ?? []).some((r) => r.active === false)) problems.push('The Active filter returned an inactive row')
    if ((inactive.items ?? []).some((r) => r.active === true)) problems.push('The Inactive filter returned an active row')
  }
  return problems
}

/** Problems comparing a product's edit form values (strings read from the inputs) with the API row. */
export function judgeEcoProductForm(api, form) {
  const problems = []
  const label = `Product "${clean(api?.name)}"`
  if (clean(form.name) !== clean(api.name)) problems.push(`${label}: the form shows name "${clean(form.name)}"`)
  if (num(form.originalPrice) !== num(api.originalPrice)) problems.push(`${label}: the form shows price ${form.originalPrice} but the API has ${api.originalPrice}`)
  if (num(form.discountedPrice) !== num(api.discountedPrice)) problems.push(`${label}: the form shows discounted price ${form.discountedPrice} but the API has ${api.discountedPrice}`)
  if (num(String(form.redeemableEcoPoints).replace(/,/g, '')) !== num(api.redeemableEcoPoints)) problems.push(`${label}: the form shows ${form.redeemableEcoPoints} eco points but the API has ${api.redeemableEcoPoints}`)
  return problems
}

/** Problems comparing a list row [sl, name, price, visible, trending, best, points, category] with the API product. */
export function judgeEcoProductRow(api, cells) {
  const problems = []
  const label = `Product "${clean(api?.name)}"`
  if (clean(cells[1]) !== clean(api.name)) problems.push(`${label}: the table shows name "${clean(cells[1])}"`)
  if (money(cells[2]) !== num(api.originalPrice)) problems.push(`${label}: the table shows price ${cells[2]} but the API has ${api.originalPrice}`)
  if (clean(cells[3]) !== (api.active ? 'ON' : 'OFF')) problems.push(`${label}: the table shows visibility ${cells[3]} but the API says ${api.active ? 'active' : 'inactive'}`)
  if (clean(cells[7]) !== clean(api.category?.name)) problems.push(`${label}: the table shows category "${clean(cells[7])}" but the API has "${clean(api.category?.name)}"`)
  return problems
}

/** Problems comparing a brand's View page with the API: name and description shown, product rows = the brand's product list. */
export function judgeEcoBrandPage(apiBrand, apiProducts, page) {
  const problems = []
  const label = `Brand "${clean(apiBrand?.name)}"`
  const text = clean(page.text)
  if (!text.includes(`Brand name : ${clean(apiBrand.name)}`)) problems.push(`${label}: the page does not show its name`)
  if (apiBrand.description && !text.includes(clean(apiBrand.description).slice(0, 60))) problems.push(`${label}: the page does not show its description`)
  const shown = page.productNames.map(clean).sort()
  const want = (apiProducts.result ?? []).map((p) => clean(p.name)).sort()
  if (JSON.stringify(shown) !== JSON.stringify(want)) problems.push(`${label}: the page lists ${shown.length} products (${shown.slice(0, 3).join('; ')}) but the API has ${want.length} on page 1 (${want.slice(0, 3).join('; ')})`)
  if (Number(apiProducts.total) !== Number(apiBrand.productscount)) problems.push(`${label}: its list says ${apiBrand.productscount} products but its product list holds ${apiProducts.total}`)
  return problems
}

/** Opens the Eco store master page and returns an API getter that reuses the page's own authorization. */
async function openMaster(session) {
  const first = await session.waitForResponse('/ecostore/admin?limit', () => session.goto('/master-directory/eco-store/list-eco-stores'))
  const authorization = (await first.request().allHeaders()).authorization
  const origin = new URL(first.url()).origin
  const get = async (path) => {
    const res = await session.context.request.get(origin + path, { headers: { authorization } })
    if (!res.ok()) throw new Error(`${path.split('?')[0]} answered ${res.status()}`)
    return res.json()
  }
  return { get }
}

async function readAll(get, path) {
  const rows = []
  for (let page = 1; page < 60; page++) {
    const body = await get(`${path}${path.includes('?') ? '&' : '?'}limit=${API_PAGE}&page=${page}`)
    rows.push(...(body.result ?? []))
    if (!(body.result ?? []).length || rows.length >= body.total) return { rows, total: body.total }
  }
  return { rows, total: rows.length }
}

/** KPI, categories, brands and products from the API, with the table of each tab compared with the API's first page. */
export async function checkEcoMasterLists(session) {
  const { get } = await openMaster(session)
  const [kpi, categories, brands, products] = await Promise.all([get('/ecostore/admin/ecostore/kpi'), readAll(get, '/ecostore/admin'), readAll(get, '/ecostore/admin/brands'), readAll(get, '/ecostore/admin/products')])
  if (!products.rows.length && !categories.rows.length) throw new NotApplicable('the Eco store has no categories or products on this environment')
  const problems = judgeEcoMaster({ kpi, categories: categories.rows, brands: brands.rows, products: products.rows })
  for (const [name, list] of [['Categories', categories], ['Brands', brands], ['Products', products]]) {
    if (list.total !== list.rows.length) problems.push(`${name}: the API total ${list.total} differs from the ${list.rows.length} rows it returned across its pages`)
  }
  const ui = await readTabs(session)
  // the same query the page sends (page 1, 10 rows). Compared as sets: rows of equal rank may come in another order between calls
  for (const [id, label, path] of [['categories', 'Categories', '/ecostore/admin'], ['brands', 'Brands', '/ecostore/admin/brands'], ['products', 'All products', '/ecostore/admin/products']]) {
    const api = (await get(`${path}?page=1&limit=10`)).result.map((r) => clean(r.name)).sort()
    const shown = ui[id].map(clean).sort()
    if (JSON.stringify(api) !== JSON.stringify(shown)) problems.push(`The ${label} table shows ${shown.length} rows (${shown.slice(0, 3).join('; ')}) that differ from the API's first page (${api.slice(0, 3).join('; ')})`)
  }
  return [...new Set(problems)]
}

function TABLE_NAMES() {
  return [...document.querySelectorAll('main .ant-tabs-tabpane-active tbody tr.ant-table-row')].map((r) => r.querySelectorAll('td')[1]?.innerText ?? '')
}

async function readTabs(session) {
  const out = {}
  for (const [id, tab] of [['categories', 'Categories'], ['brands', 'Brands'], ['products', 'All products']]) {
    await session.page.getByRole('tab', { name: tab }).click()
    await session.page.waitForSelector('main .ant-tabs-tabpane-active tbody tr.ant-table-row', { timeout: 30000 })
    await session.page.waitForTimeout(1200)
    out[id] = await session.page.evaluate(TABLE_NAMES)
  }
  return out
}

/** Search and the Active/Inactive filter narrow the lists (API), and the search box does the same on screen. Read-only. */
export async function checkEcoMasterFilters(session) {
  const { get } = await openMaster(session)
  const problems = []
  for (const [label, path, withFilter] of [['Products', '/ecostore/admin/products', true], ['Brands', '/ecostore/admin/brands', true], ['Categories', '/ecostore/admin', false]]) {
    const all = await readAll(get, path)
    if (!all.rows.length) continue
    const word = clean(all.rows[0].name).split(' ').find((w) => w.replace(/\W/g, '').length >= 4) ?? clean(all.rows[0].name)
    const q = (extra) => get(`${path}?limit=${API_PAGE}&page=1${extra}`)
    const found = await q(`&name=${encodeURIComponent(word)}`)
    const body = {
      base: { total: all.total },
      search: { term: word, total: found.total, items: found.result },
      searchUpper: await q(`&name=${encodeURIComponent(word.toUpperCase())}`),
      nomatch: await q('&name=zzqqxx-no-such-name')
    }
    if (withFilter) {
      body.active = await q('&filter=active')
      body.inactive = await q('&filter=inactive')
    }
    problems.push(...judgeEcoNarrowing(body).map((p) => `${label}: ${p}`))
  }
  // the screen: typing a word narrows the table to names containing it
  await session.page.getByRole('tab', { name: 'All products' }).click()
  await session.page.waitForTimeout(1500)
  const pane = session.page.locator('main .ant-tabs-tabpane-active')
  const products = await readAll(get, '/ecostore/admin/products')
  if (products.rows.length) {
    const word = clean(products.rows[0].name).split(' ').find((w) => w.replace(/\W/g, '').length >= 4) ?? clean(products.rows[0].name)
    const box = pane.locator('input[placeholder=Search]').first()
    await box.fill(word)
    await box.press('Enter')
    await session.page.waitForTimeout(3000)
    const names = await session.page.evaluate(TABLE_NAMES)
    if (!names.length) problems.push(`Products screen: searching "${word}" shows no rows`)
    const wrong = names.filter((n) => !key(n).includes(key(word)))
    if (wrong.length) problems.push(`Products screen: searching "${word}" shows names without it: ${wrong.slice(0, 3).join('; ')}`)
    await box.fill('')
    await box.press('Enter')
    await session.page.waitForTimeout(1500)
  }
  return [...new Set(problems)]
}

/** Opens the edit form (Escape, never Save) of the first `sample` products and the View page of the first `sample` brands and compares them with the API. */
export async function checkEcoMasterDetails(session, { sample = 2 } = {}) {
  const { get } = await openMaster(session)
  const products = await get('/ecostore/admin/products?page=1&limit=10')
  const brands = await get('/ecostore/admin/brands?page=1&limit=10')
  if (!products.result?.length && !brands.result?.length) throw new NotApplicable('the Eco store has no products or brands on this environment')
  const problems = []
  await session.page.getByRole('tab', { name: 'All products' }).click()
  await session.page.waitForSelector('main .ant-tabs-tabpane-active tbody tr.ant-table-row', { timeout: 30000 })
  await session.page.waitForTimeout(1200)
  const rows = await session.page.evaluate(() => [...document.querySelectorAll('main .ant-tabs-tabpane-active tbody tr.ant-table-row')].map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())))
  for (let i = 0; i < Math.min(sample, products.result.length); i++) {
    const api = products.result[i]
    problems.push(...judgeEcoProductRow(api, rows[i] ?? []))
    // the first action button of a row is Edit (the second is delete: never pressed)
    await session.page.locator('main .ant-tabs-tabpane-active tbody tr.ant-table-row').nth(i).locator('td:last-child button').first().click()
    await session.page.waitForSelector('#basic_name', { timeout: 15000 })
    await session.page.waitForTimeout(800)
    const form = await session.page.evaluate(() => Object.fromEntries(['name', 'originalPrice', 'discountedPrice', 'redeemableEcoPoints'].map((k) => [k, document.querySelector(`#basic_${k}`)?.value ?? ''])))
    problems.push(...judgeEcoProductForm(api, form))
    await session.page.keyboard.press('Escape')
    await session.page.waitForTimeout(800)
    if (await session.page.locator('#basic_name').count()) { await session.goto('/master-directory/eco-store/list-eco-stores'); await session.page.getByRole('tab', { name: 'All products' }).click(); await session.page.waitForTimeout(1500) }
  }
  for (const brand of (brands.result ?? []).slice(0, sample)) {
    const apiProducts = await get(`/ecostore/admin/brands/${brand.id}/products?page=1&limit=10`)
    await session.goto(`/eco-store/list-eco-products-brand/${brand.id}`)
    await session.page.waitForSelector('main tbody', { timeout: 30000 })
    await session.page.waitForTimeout(2000)
    const page = await session.page.evaluate(() => ({
      text: document.querySelector('main').innerText,
      productNames: [...document.querySelectorAll('main tbody tr.ant-table-row')].map((r) => r.querySelectorAll('td')[1]?.innerText ?? '')
    }))
    problems.push(...judgeEcoBrandPage(brand, apiProducts, page))
  }
  return [...new Set(problems)]
}

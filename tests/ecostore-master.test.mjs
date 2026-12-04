import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgeEcoMaster, judgeEcoNarrowing, judgeEcoProductForm, judgeEcoProductRow, judgeEcoBrandPage } from '../src/admin/ecostore-master.mjs'

const cats = [{ id: 'c1', name: 'Home', productscount: '2' }, { id: 'c2', name: 'Kitchen', productscount: '1' }]
const brands = [{ id: 'b1', name: 'Soap', productscount: '3' }]
const prod = (o) => ({ id: o.id, name: 'P' + o.id, brandId: 'b1', categoryId: 'c1', originalPrice: '100', discountedPrice: '80', redeemableEcoPoints: 10, active: true, ...o })
const products = [prod({ id: '1' }), prod({ id: '2' }), prod({ id: '3', categoryId: 'c2' })]
const good = { kpi: { products: 3, categories: 2, brands: 1 }, categories: cats, brands, products }

test('clean Eco store master data has no problems', () => {
  assert.deepEqual(judgeEcoMaster(good), [])
})

test('judgeEcoMaster reports KPI mismatches, blank and duplicate names, and counts that do not add up', () => {
  const p = judgeEcoMaster({ ...good, kpi: { products: 9, categories: 2, brands: 1 }, categories: [{ id: 'c1', name: 'Home', productscount: '2' }, { id: 'c2', name: ' home ', productscount: '0' }] })
  assert.ok(p.some((x) => /KPI says 9 products/.test(x)))
  assert.ok(p.some((x) => /"home" is listed more than once/.test(x)))
  assert.ok(p.some((x) => /Category product counts add up to 2 but there are 3/.test(x)))
  assert.ok(judgeEcoMaster({ ...good, brands: [{ id: 'b1', name: '  ', productscount: '3' }] }).some((x) => /has no name/.test(x)))
})

test('judgeEcoMaster reports invalid prices, discounted above price, bad points, unknown category and active twins', () => {
  const bad = [
    prod({ id: '1', originalPrice: 'abc' }),
    prod({ id: '2', originalPrice: '100', discountedPrice: '150' }),
    prod({ id: '3', redeemableEcoPoints: -4, categoryId: 'zz' }),
    prod({ id: '4', name: 'Twin' }), prod({ id: '5', name: 'twin' }), prod({ id: '6', name: 'Twin', active: false })
  ]
  const p = judgeEcoMaster({ ...good, kpi: null, products: bad })
  assert.ok(p.some((x) => /P1.*price abc is not a positive number/.test(x)))
  assert.ok(p.some((x) => /P2.*discounted price 150 is higher than the price 100/.test(x)))
  assert.ok(p.some((x) => /P3.*eco points -4/.test(x)))
  assert.ok(p.some((x) => /P3.*category is not in the category list/.test(x)))
  assert.ok(p.some((x) => /Product "Twin" is active 2 times/.test(x)))
})

test('an inactive twin is not a duplicate', () => {
  const p = judgeEcoMaster({ ...good, kpi: null, categories: [{ id: 'c1', name: 'Home', productscount: '2' }], brands: [{ id: 'b1', name: 'Soap', productscount: '2' }], products: [prod({ id: '1', name: 'Same' }), prod({ id: '2', name: 'Same', active: false })] })
  assert.deepEqual(p, [])
})

test('judgeEcoMaster says when a list did not load', () => {
  assert.deepEqual(judgeEcoMaster({ kpi: null, categories: null, brands: [], products: [] }), ['An Eco store list did not load'])
})

test('judgeEcoNarrowing accepts a consistent search and filter and reports each break', () => {
  const ok = { base: { total: 10 }, search: { term: 'bamboo', total: 2, items: [{ name: 'Bamboo pen' }, { name: 'Natural BAMBOO brush' }] }, searchUpper: { total: 2 }, nomatch: { total: 0 }, active: { total: 6, items: [{ active: true }] }, inactive: { total: 4, items: [{ active: false }] } }
  assert.deepEqual(judgeEcoNarrowing(ok), [])
  const p = judgeEcoNarrowing({ ...ok, search: { term: 'bamboo', total: 12, items: [{ name: 'Steel cup' }] }, searchUpper: { total: 1 }, nomatch: { total: 3 }, active: { total: 6, items: [{ active: false }] }, inactive: { total: 3, items: [] } })
  assert.ok(p.some((x) => /more than the 10 unfiltered/.test(x)))
  assert.ok(p.some((x) => /without it: Steel cup/.test(x)))
  assert.ok(p.some((x) => /case sensitive/.test(x)))
  assert.ok(p.some((x) => /matches nothing returned 3/.test(x)))
  assert.ok(p.some((x) => /Active \(6\) \+ Inactive \(3\)/.test(x)))
  assert.ok(p.some((x) => /Active filter returned an inactive row/.test(x)))
})

test('judgeEcoProductForm and judgeEcoProductRow compare with the API row', () => {
  const api = prod({ id: '1', name: 'Pen', originalPrice: '999', discountedPrice: '418', redeemableEcoPoints: 1400, category: { name: 'Lifestyle' } })
  assert.deepEqual(judgeEcoProductForm(api, { name: 'Pen', originalPrice: '999', discountedPrice: '418', redeemableEcoPoints: '1400' }), [])
  assert.match(judgeEcoProductForm(api, { name: 'Pen', originalPrice: '99', discountedPrice: '418', redeemableEcoPoints: '1400' })[0], /form shows price 99 but the API has 999/)
  assert.deepEqual(judgeEcoProductRow(api, ['1', 'Pen', '₹ 999.00', 'ON', 'OFF', 'OFF', '1,400', 'Lifestyle']), [])
  const p = judgeEcoProductRow(api, ['1', 'Pen', '₹ 99.00', 'OFF', 'OFF', 'OFF', '1,400', 'Home'])
  assert.equal(p.length, 3)
})

test('judgeEcoBrandPage checks name, description and product rows against the API', () => {
  const brand = { name: 'Soap', description: 'Handmade soaps for skin', productscount: '2' }
  const api = { total: 2, result: [{ name: 'A' }, { name: 'B' }] }
  assert.deepEqual(judgeEcoBrandPage(brand, api, { text: 'Profile Brand name : Soap Description : Handmade soaps for skin', productNames: ['B', 'A'] }), [])
  const p = judgeEcoBrandPage(brand, { total: 3, result: [{ name: 'A' }] }, { text: 'Brand name : Other', productNames: ['A', 'Z'] })
  assert.ok(p.some((x) => /does not show its name/.test(x)))
  assert.ok(p.some((x) => /does not show its description/.test(x)))
  assert.ok(p.some((x) => /lists 2 products/.test(x)))
  assert.ok(p.some((x) => /says 2 products but its product list holds 3/.test(x)))
})

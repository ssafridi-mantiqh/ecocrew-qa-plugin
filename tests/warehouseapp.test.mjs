import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseWarehouseAppStock, compareAppStockToAdmin } from '../src/chains/warehouseapp.mjs'

const screen = (...texts) => ({ attributes: {}, children: texts.map((text) => ({ attributes: { text }, children: [] })) })
const SCREEN = screen('Stock Summary', 'Total Stock Summary :', '₹76.00', 'Search for a product', 'Category', 'Loaded', 'Loaded Price', 'Plastic', '11.00', '₹76.00', 'Paper', '2.50', '₹1,010.00', 'Orders', 'Progress', 'Profile')

test('parses the Warehouse App stock summary screen', () => {
  assert.deepEqual(parseWarehouseAppStock(SCREEN), { total: 76, categories: { Plastic: { kg: 11, value: 76 }, Paper: { kg: 2.5, value: 1010 } } })
})

test('another screen is refused, not read as empty stock', () => {
  assert.throws(() => parseWarehouseAppStock(screen('Orders', 'Inward data not found.')), /Stock Summary screen/)
})

test('compares the app stock with the admin stock, category by category', () => {
  const admin = { total: 76, categories: { Plastic: { kg: 11, value: 76 } } }
  assert.deepEqual(compareAppStockToAdmin({ total: 76, categories: { Plastic: { kg: 11, value: 76 } } }, admin), [])
  const p = compareAppStockToAdmin({ total: 80, categories: { Plastic: { kg: 12, value: 76 }, Paper: { kg: 1, value: 5 } } }, admin)
  assert.equal(p.length, 3)
  assert.match(p.join('|'), /Total stock is ₹80/)
  assert.match(p.join('|'), /Plastic: 12 kg/)
  assert.match(p.join('|'), /Paper is in the Warehouse App stock/)
})

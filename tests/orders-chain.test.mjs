import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { orderValueFromRatecard, stockSum } from '../src/chains/orders.mjs'
import { readRateCard } from '../src/admin/ratecard.mjs'
import { chainToSteps } from '../src/chains/run.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'

test('orderValueFromRatecard sums quantity times the rate-card price for each material', () => {
  const order = { materials: [{ material: 'Black Plastic', qty: 4 }, { material: 'Hard plastic', qty: 5 }] }
  assert.equal(orderValueFromRatecard(order, { 'Black Plastic': 4, 'Hard plastic': 8 }), 56)
})

test('orderValueFromRatecard names a material that is not on the rate card', () => {
  assert.throws(() => orderValueFromRatecard({ materials: [{ material: 'Gold', qty: 1 }] }, { 'Hard plastic': 8 }), /"Gold" is not on the rate card/)
})

test('orderValueFromRatecard fails on an order without materials instead of returning 0', () => {
  assert.throws(() => orderValueFromRatecard({ materials: [] }, {}), /no materials/i)
})

test('stockSum adds the category values of a warehouse stock summary', () => {
  assert.equal(stockSum({ total: 1368, categories: { Plastic: { kg: 60, value: 530 }, Metals: { kg: 10, value: 230 } } }), 760)
})

test('a verb receives the values saved by earlier steps as vars', async () => {
  let seen = null
  const vocab = { peek: async (ctx, args, { vars }) => { seen = vars.a; return 1 }, put: async () => 42 }
  const chain = { id: 'c', title: 'C', connects: ['orders'], needs: { personas: [], mutates: false }, steps: [{ app: 'x', do: 'put', save: 'a' }, { app: 'x', do: 'peek' }] }
  const steps = chainToSteps(chain, vocab)
  for (const s of steps) await s.run({ sessions: {} })
  assert.equal(seen, 42)
})

test('readRateCard also returns the price of every visible item', async () => {
  const cats = [{ text: '1 Plastic 1 1 View materials ON', href: '/rate-card/list-rate-card-materials/p' }]
  let rows = cats
  const s = {
    goto: async (p) => { rows = p.includes('list-rate-card-materials') ? [['1', 'Hard plastic', '₹ 8.00', 'ON', 'kg', '', 'View']] : cats },
    ensureCity: async () => {}, page: { waitForSelector: async () => {}, waitForTimeout: async () => {}, evaluate: async (fn) => (fn.name === 'CLICK_NEXT' ? false : rows) }
  }
  assert.deepEqual((await readRateCard(s, { city: 'Kadapa' })).prices, { 'Hard plastic': 8 })
})

test('the two order chains ship and validate against the real vocabulary', () => {
  const ids = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY).map((c) => c.id)
  assert.ok(ids.includes('ratecard-price-to-order-amount') && ids.includes('stock-summary-adds-up'))
})

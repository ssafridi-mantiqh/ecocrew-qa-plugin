import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseCategoryRows, parseMaterialRows, readRateCard } from '../src/admin/ratecard.mjs'
import { parsePickerHierarchy, readItemPicker, UI_LABELS } from '../src/chains/picker.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { fileURLToPath } from 'node:url'

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'))

test('parseCategoryRows reads name, visibility and link, including the hidden Papers category', () => {
  const cats = parseCategoryRows(fx('ratecard-categories.json'))
  assert.equal(cats.length, 10)
  assert.deepEqual(cats[0], { name: 'Papers', visible: false, active: 11, href: '/rate-card/list-rate-card-materials/09453a3d-d8df-4fd0-ab0d-d858d074b795' })
  assert.equal(cats[1].name, 'Plastic')
  assert.equal(cats[1].visible, true)
  assert.equal(cats.find((c) => c.name === 'Large Appliances').visible, true)
})

test('parseMaterialRows reads name, price, unit and visibility and ignores the empty spacer row', () => {
  const items = parseMaterialRows(fx('ratecard-materials.json'))
  assert.equal(items.length, 10)
  assert.deepEqual(items[0], { name: 'Newspapers', price: 12, unit: 'kg', visible: true })
  assert.equal(items.at(-1).name, 'Textbooks')
})

test('readRateCard returns visible items of visible categories only, and the visible category names', async () => {
  const cats = fx('ratecard-categories.json')
  const mats = { plastic: [['1', 'Hard plastic', '₹ 8.00', 'ON', 'kg', '', 'View'], ['2', 'Old item', '₹ 1.00', 'OFF', 'kg', '', 'View']] }
  const visited = []
  let rowsFor = null
  let pageNo = 0
  const page2 = [['3', 'Second page item', '₹ 5.00', 'ON', 'kg', '', 'View']]
  const s = {
    goto: async (p) => { visited.push(p); pageNo = 0; rowsFor = p.includes('f309931e') ? mats.plastic : p.includes('list-rate-card-materials') ? [] : cats },
    ensureCity: async () => {},
    page: {
      waitForSelector: async () => {}, waitForTimeout: async () => {},
      evaluate: async (fn) => {
        if (fn.name === 'CLICK_NEXT') { if (rowsFor === mats.plastic && pageNo === 0) { pageNo = 1; return true } return false }
        return rowsFor === mats.plastic && pageNo === 1 ? page2 : rowsFor
      }
    }
  }
  const out = await readRateCard(s, { city: 'Kadapa' })
  assert.ok(!visited.some((p) => p.includes('09453a3d')), 'the hidden Papers category must not be opened')
  assert.deepEqual(out.items, ['Hard plastic', 'Second page item'], 'items on the second page of a category must be read too')
  assert.ok(out.categories.includes('Plastic') && !out.categories.includes('Papers'))
})

const node = (text, y) => ({ attributes: { text, bounds: `[40,${y}][300,${y + 40}]` }, children: [] })
const screen = (...names) => ({ attributes: {}, children: names.map((n, i) => node(n, 400 + i * 100)) })

test('parsePickerHierarchy returns the screen texts without the UI labels', () => {
  const names = parsePickerHierarchy(screen('Complete Pickup', 'Search for Item', 'Hard plastic', 'Plastic', 'Continue'))
  assert.deepEqual(names, ['Hard plastic', 'Plastic'])
  assert.ok(UI_LABELS.includes('Continue'))
})

test('readItemPicker scrolls until two screens in a row add nothing new, and returns every name once', async () => {
  const screens = [screen('Complete Pickup', 'Hard plastic', 'Plastic toys'), screen('Complete Pickup', 'Plastic toys', 'Steel'), screen('Complete Pickup', 'Steel'), screen('Complete Pickup', 'Steel')]
  let i = 0
  let swipes = 0
  const names = await readItemPicker({ hierarchy: async () => screens[Math.min(i, screens.length - 1)], swipe: async () => { swipes++; i++ }, maxScrolls: 20 })
  assert.deepEqual(names.sort(), ['Hard plastic', 'Plastic toys', 'Steel'])
  assert.ok(swipes <= 4)
})

test('readItemPicker fails clearly when the Complete Pickup screen is not showing', async () => {
  await assert.rejects(readItemPicker({ hierarchy: async () => screen('Home', 'Refer and Earn'), swipe: async () => {} }), /Complete Pickup/)
})

test('the shipped chains validate against the real vocabulary', () => {
  const chains = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
  assert.ok(chains.some((c) => c.id === 'ratecard-to-pickup-app'))
})

test('a visible category with no active items is not expected in the picker (empty categories show no header)', async () => {
  const cats = fx('ratecard-categories.json')
  const s = { goto: async () => {}, ensureCity: async () => {}, page: { waitForSelector: async () => {}, waitForTimeout: async () => {}, evaluate: async (fn) => (fn.name === 'CLICK_NEXT' ? false : cats) } }
  const out = await readRateCard(s, { city: 'Kadapa' })
  assert.ok(!out.categories.includes('matress') && !out.categories.includes('testerrrrrr'))
  assert.ok(out.categories.includes('Plastic'))
})

test('parsePickerHierarchy drops clock times from the status bar', () => {
  const names = parsePickerHierarchy(screen('Complete Pickup', '23:01', 'Hard plastic', '9:05'))
  assert.deepEqual(names, ['Hard plastic'])
})

test('readItemPicker scrolls back to the top first when the list was left scrolled down', async () => {
  const top = screen('Complete Pickup', 'Frequently Picked Items', 'Hard plastic')
  const bottom = screen('Complete Pickup', 'Cables')
  let atTop = false
  let ups = 0
  const names = await readItemPicker({
    hierarchy: async () => (atTop ? top : bottom),
    swipe: async () => { if (atTop) ups++ },
    swipeBack: async () => { atTop = true },
    maxScrolls: 5
  })
  assert.ok(names.includes('Hard plastic'), 'the top of the list must be read')
  assert.ok(ups >= 0)
})

test('readItemPicker leaves the list scrolled back to the top, as it found it', async () => {
  const top = screen('Complete Pickup', 'Frequently Picked Items', 'Hard plastic')
  const mid = screen('Complete Pickup', 'Steel')
  let pos = 0
  const names = await readItemPicker({
    hierarchy: async () => (pos === 0 ? top : mid),
    swipe: async () => { pos = Math.min(pos + 1, 2) },
    swipeBack: async () => { pos = Math.max(pos - 1, 0) },
    maxScrolls: 10
  })
  assert.ok(names.includes('Steel'))
  assert.equal(pos, 0, 'the list must be back at the top')
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parsePaymentModes, customerFacingModes, parseNgos, readPaymentModes, readNgos } from '../src/admin/payments.mjs'
import { parsePayoutOptions } from '../src/chains/payout.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'))

test('parsePaymentModes reads name and status, ignoring the empty spacer row', () => {
  const modes = parsePaymentModes(fx('payment-modes-rows.json').rows)
  assert.deepEqual(modes.map((m) => [m.name, m.on]), [['Cash', true], ['Donation', true], ['Google Pay', false], ['PhonePe', false], ['Upi', true]])
})

test('customerFacingModes keeps active modes the customer can choose: Cash is executive-only, Upi is shown as UPI', () => {
  assert.deepEqual(customerFacingModes(parsePaymentModes(fx('payment-modes-rows.json').rows)).sort(), ['Donation', 'UPI'])
})

test('parseNgos reads name and visibility', () => {
  const ngos = parseNgos(fx('ngos-rows.json').rows)
  assert.equal(ngos[0].name, 'Project Smile Trust')
  assert.equal(ngos[0].visible, true)
})

test('parsePayoutOptions reads the options and the NGO from the real User App hierarchy', () => {
  const out = parsePayoutOptions(fx('hierarchy-payout-options.json'))
  assert.deepEqual(out.options.sort(), ['Donation', 'UPI'])
  assert.equal(out.ngo, 'Project Smile Trust')
})

test('parsePayoutOptions fails clearly when the payout screen is not showing', () => {
  assert.throws(() => parsePayoutOptions({ attributes: { text: 'Home' }, children: [] }), /payment acceptance mode/)
})

test('readPaymentModes and readNgos open their pages and return the parsed lists', async () => {
  const paths = []
  const make = (rows) => ({
    goto: async (p) => paths.push(p), ensureCity: async () => {},
    page: { waitForSelector: async () => {}, waitForTimeout: async () => {}, evaluate: async () => rows }
  })
  assert.deepEqual(await readPaymentModes(make(fx('payment-modes-rows.json').rows)), ['Donation', 'UPI'])
  assert.ok((await readNgos(make(fx('ngos-rows.json').rows))).includes('Project Smile Trust'))
  assert.deepEqual(paths, ['/master-directory/payment-modes/list-payment-modes', '/master-directory/NGOs'])
})

test('the payment chain ships and validates against the real vocabulary', () => {
  const chains = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
  assert.ok(chains.some((c) => c.id === 'payment-modes-to-user-app'))
})

test('the payment-mode and NGO lists are global pages: their verbs skip the city step and never select a city', async () => {
  assert.equal(VOCABULARY['read-payment-modes'].hq, true)
  assert.equal(VOCABULARY['read-ngos'].hq, true)
  let selected = 0
  const s = { goto: async () => {}, ensureCity: async () => { selected++ }, page: { waitForSelector: async () => {}, waitForTimeout: async () => {}, evaluate: async () => fx('ngos-rows.json').rows } }
  await readNgos(s)
  assert.equal(selected, 0)
})

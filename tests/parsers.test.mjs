import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  extractOtpFromHierarchy,
  parseOcc,
  parseStock,
  stockDelta,
  parseListRow,
  STATUS
} from '../src/parsers.mjs'

const fx = (name) => new URL(`./fixtures/${name}`, import.meta.url)
const json = (name) => JSON.parse(readFileSync(fx(name), 'utf8'))
const text = (name) => readFileSync(fx(name), 'utf8')

test("extractOtpFromHierarchy returns '2961' for hierarchy-unload-otp.json", () => {
  assert.equal(extractOtpFromHierarchy(json('hierarchy-unload-otp.json')), '2961')
})

test('extractOtpFromHierarchy returns null for hierarchy-user-login.json', () => {
  assert.equal(extractOtpFromHierarchy(json('hierarchy-user-login.json')), null)
})

test('parseOcc on occ-after-close.txt', () => {
  const o = parseOcc(text('occ-after-close.txt'))
  assert.deepEqual(o.materials, [{ category: 'Plastic', material: 'Hard plastic', qty: 5, total: 40 }])
  assert.equal(o.paymentMode, 'Cash')
  assert.equal(o.pickupValue, 40)
  assert.equal(o.pickupCharges, -30)
  assert.equal(o.amountReceived, 10)
})

test('parseStock on stock-after.json', () => {
  const s = parseStock(json('stock-after.json'))
  assert.equal(s.total, 1248)
  assert.deepEqual(s.categories.Plastic, { kg: 45, value: 410 })
})

test('stockDelta reports the Plastic change and the total change', () => {
  const before = { total: 1208, categories: { Plastic: { kg: 40, value: 370 }, Metals: { kg: 10, value: 230 } } }
  const after = parseStock(json('stock-after.json'))
  const d = stockDelta(before, after)
  assert.deepEqual(d.categories.Plastic, { kg: 5, value: 40 })
  assert.equal(d.total, 40)
  assert.equal(d.categories.Metals, undefined, 'unchanged categories are not reported')
})

test('parseListRow on each entry of list-rows.json', () => {
  const { rows } = json('list-rows.json')
  const parsed = rows.map(parseListRow)
  for (const p of parsed) {
    assert.equal(p.customer, 'Shahid')
    assert.equal(p.mobile, '9000000001')
    assert.equal(p.date, '2026-12-02')
    assert.equal(p.executive, 'sameer')
  }
  assert.deepEqual(parsed.map((p) => p.status), [STATUS.ASSIGNED, STATUS.ARRIVED, STATUS.REACHED, STATUS.UNLOADED])
})

test('parseListRow gives executive null for an unassigned order', () => {
  const p = parseListRow('1 Shahid 9000000001 2026-12-02 Tomorrow - - 34/14, Sundupalli Road, Rayachoti 516269, Andhra Pradesh - - - Order placed View')
  assert.equal(p.executive, null)
  assert.equal(p.status, STATUS.PLACED)
})

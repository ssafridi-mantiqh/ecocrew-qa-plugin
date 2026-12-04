import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stageOf, summariseB2bOrder, openB2bOrders, cancelCustomerB2bOrders } from '../src/admin/b2b-order.mjs'
import { b2bPlan, checkB2bCollected, b2bSteps } from '../src/steps/b2b.mjs'
import { solidPng } from '../src/qa-image.mjs'

const order = (o) => ({ id: 'o1', timeSlotId: 's1', status: 'placed', executiveId: null, amountReceived: 0, pickupCharge: 0, ...o })

test('stageOf reads the order status and the executive', () => {
  assert.equal(stageOf(order({})), 'placed')
  assert.equal(stageOf(order({ executiveId: 'e1' })), 'assigned')
  assert.equal(stageOf(order({ executiveDetails: { id: 'e1' } })), 'assigned')
  for (const s of ['closed', 'un_loaded', 'cancelled']) assert.equal(stageOf(order({ status: s, executiveId: 'e1' })), s)
})

test('summariseB2bOrder gives the fields the steps use', () => {
  const s = summariseB2bOrder(order({ status: 'closed', amountReceived: '36', paymentMode: { name: 'Cash' }, timeSlotDetails: { label: 'Evening Slot' }, executiveDetails: { name: 'Exec' }, userBusinessDetails: { name: 'Biz' } }))
  assert.deepEqual({ ...s }, { id: 'o1', slotId: 's1', slot: 'Evening', stage: 'closed', business: 'Biz', pickupDate: undefined, amountReceived: 36, pickupCharge: 0, paymentMode: 'Cash', executive: 'Exec' })
})

test('only placed and assigned orders block a new one', () => {
  const list = ['placed', 'assigned', 'closed', 'un_loaded', 'cancelled'].map((stage) => ({ id: stage, stage }))
  assert.deepEqual(openB2bOrders(list).map((o) => o.id), ['placed', 'assigned'])
})

test('cancelCustomerB2bOrders keeps open orders when asked, cancels them otherwise', async () => {
  const find = async () => [{ id: 'a', stage: 'placed', slotId: 's' }, { id: 'b', stage: 'closed', slotId: 's' }]
  const done = []
  const cancel = async (_s, o) => done.push(o.id)
  assert.deepEqual(await cancelCustomerB2bOrders({}, { mobile: '1', city: 'X' }, { keep: true, find, cancel }), { cancelled: 0, ids: [], kept: ['a'] })
  assert.deepEqual(done, [])
  assert.deepEqual(await cancelCustomerB2bOrders({}, { mobile: '1', city: 'X' }, { find, cancel }), { cancelled: 1, ids: ['a'] })
  assert.deepEqual(done, ['a'])
})

test('checkB2bCollected names each problem', () => {
  const closed = { stage: 'closed', paymentMode: 'Cash', amountReceived: 36, pickupCharge: 0 }
  assert.deepEqual(checkB2bCollected(closed, { weightKg: 3, executivePayment: 'Cash', ratePerKg: 12 }), [])
  assert.deepEqual(checkB2bCollected(closed, { weightKg: 3, executivePayment: 'Cash' }), [])
  assert.match(checkB2bCollected(closed, { weightKg: 3, executivePayment: 'Cash', ratePerKg: 11 })[0], /₹36 but 3 kg at ₹11\/kg is ₹33/)
  assert.match(checkB2bCollected({ ...closed, paymentMode: 'UPI' }, { weightKg: 3, executivePayment: 'Cash' })[0], /Payment mode is "UPI"/)
  assert.match(checkB2bCollected({ ...closed, stage: 'assigned' }, { weightKg: 3, executivePayment: 'Cash' })[0], /"assigned" but "closed"/)
  assert.match(checkB2bCollected({ ...closed, amountReceived: 0 }, { weightKg: 3, executivePayment: 'Cash' })[0], /not above zero/)
})

test('b2bPlan: a fresh letters-only business name unless one is configured', () => {
  const p = b2bPlan({ run: {} }, 'run-2026-12-04-0123')
  assert.match(p.name, /^QA Business [a-z]{1,5}$/)
  assert.equal(p.reuse, false)
  assert.equal(p.material, 'Newspapers')
  assert.match(p.upiId, /^[a-z]+@okaxis$/)
  const q = b2bPlan({ run: { b2bMaterial: 'Books', b2bWeightKg: 5, b2bRatePerKg: 12 }, business: { name: 'My Shop' } }, 'x')
  assert.deepEqual({ name: q.name, reuse: q.reuse, material: q.material, weightKg: q.weightKg, ratePerKg: q.ratePerKg }, { name: 'My Shop', reuse: true, material: 'Books', weightKg: 5, ratePerKg: 12 })
})

test('the B2B step list is complete, ordered, and ends with cleanup and the report', () => {
  const ids = b2bSteps.map((s) => s.id)
  assert.deepEqual(ids, ['doctor', 'preflight-b2b', 'register-business', 'approve-business', 'place-b2b-order', 'admin-sees-placed-b2b', 'rule-open-b2b-order', 'assign-b2b', 'rule-assigned-b2b-order', 'pickup-business-collect', 'cancel-leftover-b2b-order', 'report'])
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(b2bSteps.find((s) => s.id === 'cancel-leftover-b2b-order').always, true)
  for (const s of b2bSteps) assert.equal(typeof s.run, 'function')
})

test('solidPng makes a valid PNG of the requested size', () => {
  const png = solidPng(800, 400)
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  assert.equal(png.readUInt32BE(16), 800)
  assert.equal(png.readUInt32BE(20), 400)
  assert.equal(png.subarray(-8, -4).toString('ascii'), 'IEND')
})

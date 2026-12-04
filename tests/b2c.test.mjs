import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.mjs'
import { checkCollected, flowEnv, b2cSteps, waitForStars, edgeNote } from '../src/steps/b2c.mjs'

const run = { material: 'Hard plastic', weightKg: 5, executivePayment: 'Cash' }
const occ = {
  materials: [{ category: 'Plastic', material: 'Hard plastic', qty: 5, total: 40 }],
  paymentMode: 'Cash',
  pickupValue: 40,
  pickupCharges: -30,
  amountReceived: 10
}

test('checkCollected accepts the verified Cash run (5 kg Hard plastic, ₹40, -₹30, ₹10)', () => {
  assert.deepEqual(checkCollected(occ, run), [])
})

test('checkCollected names a wrong quantity, a wrong material and a wrong payment mode', () => {
  assert.ok(checkCollected({ ...occ, materials: [{ ...occ.materials[0], qty: 4 }] }, run).some((m) => /quantity/i.test(m)))
  assert.ok(checkCollected({ ...occ, materials: [{ ...occ.materials[0], material: 'Soft plastic' }] }, run).some((m) => /material/i.test(m)))
  assert.ok(checkCollected({ ...occ, paymentMode: 'UPI' }, run).some((m) => /payment mode/i.test(m)))
})

test('checkCollected checks received = value + charges for Cash, and skips that check for other modes', () => {
  assert.ok(checkCollected({ ...occ, amountReceived: 12 }, run).some((m) => /received/i.test(m)))
  assert.deepEqual(checkCollected({ ...occ, paymentMode: 'UPI', amountReceived: 9 }, { ...run, executivePayment: 'UPI' }), [])
})

test('flowEnv builds the parameters for each app from the config and the environment', () => {
  const config = loadConfig(undefined, {})
  config.customer.mobile = '9000000001'
  config.executive.mobile = '9000000002'
  config.manager.mobile = '9000000003'
  const env = { ECOCREW_CUSTOMER_OTP: '4321', ECOCREW_EXECUTIVE_PASSWORD: 'e-pw', ECOCREW_MANAGER_PASSWORD: 'm-pw' }
  const ctx = { config, env, state: { values: { pickupCode: '5442', unloadOtp: '2961', warehouseName: 'Sanjeev Nagar', material: 'Hard plastic', weightKg: 5 } } }
  assert.deepEqual(flowEnv(ctx, 'customer'), {
    PHONE: '9000000001', OTP: '4321', SLOT: 'Evening', CUSTOMER_PAYOUT: 'Donation', EDGE_CASES: 'false'
  })
  assert.deepEqual(flowEnv(ctx, 'executive'), {
    PHONE: '9000000002', PASSWORD: 'e-pw', PICKUP_CODE: '5442', MATERIAL: 'Hard plastic', WEIGHT_KG: '5',
    EXEC_PAYMENT: 'Cash', WAREHOUSE: 'Sanjeev Nagar', EDGE_CASES: 'false'
  })
  assert.deepEqual(flowEnv(ctx, 'manager'), {
    PHONE: '9000000003', PASSWORD: 'm-pw', UNLOAD_OTP: '2961', WEIGHT_KG: '5', EDGE_CASES: 'false'
  })
})

test('flowEnv leaves out values that are not known yet instead of passing "undefined"', () => {
  const ctx = { config: loadConfig(undefined, {}), env: {}, state: { values: {} } }
  const e = flowEnv(ctx, 'executive')
  assert.ok(!('PICKUP_CODE' in e) && !('WAREHOUSE' in e))
})

test('b2cSteps has the fourteen steps in the planned order, with the right mutating and admin flags', () => {
  assert.deepEqual(b2cSteps.map((s) => s.id), [
    'doctor', 'preflight', 'place-order', 'admin-sees-placed', 'rule-open-order', 'assign', 'rule-assigned-order', 'pickup-trip',
    'pickup-collect', 'pickup-handover', 'warehouse-unload', 'customer-closeout', 'cancel-leftover-order', 'report'
  ])
  const mutating = b2cSteps.filter((s) => s.mutates).map((s) => s.id)
  assert.deepEqual(mutating, ['place-order', 'assign', 'pickup-trip', 'pickup-collect', 'pickup-handover', 'warehouse-unload', 'customer-closeout', 'cancel-leftover-order'])
  const admin = b2cSteps.filter((s) => s.usesAdmin).map((s) => s.id)
  assert.deepEqual(admin, ['preflight', 'admin-sees-placed', 'assign', 'pickup-trip', 'pickup-collect', 'pickup-handover', 'warehouse-unload', 'customer-closeout', 'cancel-leftover-order'])
  assert.deepEqual(b2cSteps.filter((s) => s.always).map((s) => s.id), ['cancel-leftover-order'])
  for (const s of b2cSteps) assert.equal(typeof s.run, 'function')
})

test('waitForStars keeps reading until the rating shows up', async () => {
  const reads = [0, 0, 5]
  let i = 0
  const s = { persona: 'superAdmin' }
  const n = await waitForStars(s, 5, async () => reads[i++], { timeoutMs: 1000, intervalMs: 1 })
  assert.equal(n, 5)
  assert.equal(i, 3)
})

test('waitForStars names who saw what when the rating never arrives', async () => {
  const s = { persona: 'subAdmin' }
  await assert.rejects(waitForStars(s, 5, async () => 2, { timeoutMs: 20, intervalMs: 1 }), /subAdmin sees 2 filled stars but 5 were expected/)
})

test('edgeNote adds the sentence only when edge cases are on', () => {
  assert.equal(edgeNote({ run: { edgeCases: true } }, 'a wrong code was rejected'), '; a wrong code was rejected')
  assert.equal(edgeNote({ run: { edgeCases: false } }, 'a wrong code was rejected'), '')
})

test('flowEnv uses the material and weight chosen for this run (stored in the run values), not the config placeholder', () => {
  const config = loadConfig(undefined, {})
  config.run.material = 'random'
  config.run.weightKg = 'random'
  const ctx = { config, env: {}, state: { values: { material: 'Cardboard', weightKg: 7 } } }
  assert.equal(flowEnv(ctx, 'executive').MATERIAL, 'Cardboard')
  assert.equal(flowEnv(ctx, 'executive').WEIGHT_KG, '7')
  assert.equal(flowEnv(ctx, 'manager').WEIGHT_KG, '7')
})

test('flowEnv passes EXPECT_CANCEL to the rules check, and the rule steps change no data', () => {
  const ctx = { config: loadConfig(undefined, {}), env: { ECOCREW_CUSTOMER_OTP: '1234' }, state: { values: {} } }
  assert.equal(flowEnv(ctx, 'customer', { EXPECT_CANCEL: 'true' }).EXPECT_CANCEL, 'true')
  for (const id of ['rule-open-order', 'rule-assigned-order']) assert.equal(b2cSteps.find((s) => s.id === id).mutates, false)
})

test('cleanup keeps a stopped run\'s order so --resume can continue, and cancels only with cancelOnStop', async () => {
  const step = b2cSteps.find((s) => s.id === 'cancel-leftover-order')
  const find = async () => [{ id: 'o1', slot: 'Morning' }]
  const calls = []
  const base = { runDir: '/x/runs/run-1', sessions: { superAdmin: {} }, config: { customer: { mobile: '819' }, run: {} }, orderTools: { find, cancel: async (_s, o) => calls.push(o.id) } }
  const kept = await step.run(base)
  assert.deepEqual(calls, [])
  assert.match(kept.detail, /left open.*--resume run-1/s)
  const cancelled = await step.run({ ...base, config: { ...base.config, run: { cancelOnStop: true } } })
  assert.deepEqual(calls, ['o1'])
  assert.match(cancelled.detail, /Cancelled 1/)
})

test('payment mode is compared without regard to letter case (the admin shows "Upi" for UPI)', () => {
  assert.deepEqual(checkCollected({ ...occ, paymentMode: 'Upi', amountReceived: 9 }, { ...run, executivePayment: 'UPI' }), [])
})

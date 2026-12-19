/** The eleven steps of the B2C order flow. Bodies are thin: they call the doctor, Maestro, preflight and admin checks. */
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { doctor } from '../doctor.mjs'
import { runMaestroFlow } from '../maestro.mjs'
import { runPreflight } from '../preflight.mjs'
import { pollUntil } from '../wait.mjs'
import { setValue, recordDifferences, saveState } from '../state.mjs'
import { writeReport } from '../report.mjs'
import { cancelCustomerOrders } from '../admin/ordercancel.mjs'
import { extractOtpFromHierarchy, stockDelta, STATUS } from '../parsers.mjs'
import {
  compareViews, discoverWarehouse, findOrderIds, readExecutiveName, readListStatus, readOcc,
  readPickupCode, readRatingStars, readStock, assignExecutive
} from '../admin/checks.mjs'

import { resolveCollection } from '../randomize.mjs'

const FLOW_DIR = fileURLToPath(new URL('../../flows/maestro/', import.meta.url))

/** The material and weight this run collects: chosen once in preflight (so a resume keeps them), else as configured. */
export function collection(ctx) {
  const v = ctx.state.values
  return { material: v.material ?? ctx.config.run.material, weightKg: v.weightKg ?? ctx.config.run.weightKg }
}

/** Parameters (-e) for a phone flow, by who is acting. Unknown values are left out, never "undefined". */
export function flowEnv(ctx, who, extra = {}) {
  const { config, env } = ctx
  const v = ctx.state.values
  const base = { EDGE_CASES: String(config.run.edgeCases) }
  const only = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined && x !== null && x !== ''))
  if (who === 'customer') {
    return only({ PHONE: config.customer.mobile, OTP: env.ECOCREW_CUSTOMER_OTP, SLOT: config.run.slot, CUSTOMER_PAYOUT: config.run.customerPayout, ...base, ...extra })
  }
  if (who === 'executive') {
    return only({
      PHONE: config.executive.mobile, PASSWORD: env.ECOCREW_EXECUTIVE_PASSWORD, PICKUP_CODE: v.pickupCode,
      MATERIAL: collection(ctx).material, WEIGHT_KG: String(collection(ctx).weightKg), EXEC_PAYMENT: config.run.executivePayment,
      WAREHOUSE: v.warehouseName, ...base
    })
  }
  return only({ PHONE: config.manager.mobile, PASSWORD: env.ECOCREW_MANAGER_PASSWORD, UNLOAD_OTP: v.unloadOtp, WEIGHT_KG: String(collection(ctx).weightKg), ...base })
}

/** "; <sentence>" when the run has edge cases switched on (the phone flows assert the error message), else nothing. */
export function edgeNote(config, sentence) {
  return config.run.edgeCases ? `; ${sentence}` : ''
}

/** What the order page should show after the executive closed the pickup; one message per problem. */
export function checkCollected(occ, run) {
  const problems = []
  const m = occ.materials.find((x) => x.material === run.material)
  if (!m) problems.push(`Material "${run.material}" is not in the order (found: ${occ.materials.map((x) => x.material).join(', ') || 'none'})`)
  else if (m.qty !== run.weightKg) problems.push(`Quantity is ${m.qty} kg but ${run.weightKg} kg was entered`)
  if (String(occ.paymentMode).toLowerCase() !== String(run.executivePayment).toLowerCase()) problems.push(`Payment mode is "${occ.paymentMode}" but "${run.executivePayment}" was chosen`)
  if (run.executivePayment === 'Cash') {
    const expected = occ.pickupValue + occ.pickupCharges
    if (Math.abs(occ.amountReceived - expected) > 0.01) problems.push(`Amount received is ₹${occ.amountReceived} but pickup value plus charges is ₹${expected}`)
  }
  return problems
}

export async function phone(ctx, flow, who, extra = {}) {
  const debugDir = join(ctx.runDir, 'maestro', flow)
  const r = await runMaestroFlow({
    maestroBin: ctx.maestro.bin,
    device: ctx.maestro.device,
    flow: join(FLOW_DIR, `${flow}.yaml`),
    env: flowEnv(ctx, who, extra),
    debugDir,
    exec: ctx.exec,
    secrets: ctx.secrets
  })
  if (!r.passed) throw new Error(`Phone flow ${flow} stopped at: ${r.failedStep ?? 'unknown step'} (see ${debugDir})`)
  return { debugDir, durationMs: r.durationMs }
}

/** Waits until this admin session shows the expected status for the customer's order; names what it saw otherwise. */
async function waitForStatus(s, opts, expected, { timeoutMs = 90000, intervalMs = 3000 } = {}) {
  let last = null
  try {
    await pollUntil(async () => {
      last = await readListStatus(s, opts)
      return last === expected ? true : null
    }, { timeoutMs, intervalMs, what: `status "${expected}"` })
  } catch (err) {
    if (!/^Timed out/.test(err.message)) throw err
    throw new Error(`${s.persona} sees "${last}" but "${expected}" was expected`)
  }
}

/** Every admin session must reach the expected status; the sessions are then compared with each other. */
async function expectStatusEverywhere(ctx, stepId, expected, opts) {
  const seen = {}
  for (const [persona, s] of Object.entries(ctx.sessions)) {
    await waitForStatus(s, opts, expected)
    seen[persona] = expected
  }
  return seen
}

/** Reads the star count until it equals `expected` (the rating reaches the admin a moment after the phone submits it). */
export async function waitForStars(s, expected, read, { timeoutMs = 60000, intervalMs = 3000 } = {}) {
  let last = null
  try {
    await pollUntil(async () => {
      last = await read()
      return last === expected ? true : null
    }, { timeoutMs, intervalMs, what: `${expected} filled stars` })
  } catch (err) {
    if (!/^Timed out/.test(err.message)) throw err
    throw new Error(`${s.persona} sees ${last} filled stars but ${expected} were expected`)
  }
  return last
}

async function readBoth(ctx, fn) {
  const out = {}
  for (const [persona, s] of Object.entries(ctx.sessions)) out[persona] = await fn(s)
  return out
}

function compareAll(ctx, stepId, views) {
  const [a, b] = Object.values(views)
  if (b === undefined) return []
  const diffs = compareViews(a, b)
  recordDifferences(ctx.state, stepId, diffs)
  return diffs
}

const ids = (ctx) => ({ orderId: ctx.state.values.orderId, slotId: ctx.state.values.slotId })
const ongoing = (ctx) => ({ kind: 'Ongoing', mobile: ctx.config.customer.mobile, slot: ctx.config.run.slot })

export const b2cSteps = [
  {
    id: 'doctor', title: 'Check the environment (doctor)', mutates: false, usesAdmin: false,
    async run(ctx) {
      const checks = await doctor({ exec: ctx.exec, config: ctx.config, env: ctx.env })
      const failed = checks.filter((c) => !c.ok && c.id !== 'notifications')
      if (failed.length) throw new Error(failed.map((c) => `${c.id}: ${c.message}${c.fix ? ` (${c.fix})` : ''}`).join('; '))
      const warn = checks.filter((c) => !c.ok)
      return warn.length
        ? { label: 'OBSERVED', detail: warn.map((c) => `${c.id}: ${c.message}`).join('; ') }
        : { label: 'VERIFIED', detail: 'All environment checks passed' }
    }
  },
  {
    id: 'preflight', title: 'Preflight: city, warehouse, executive, open orders, User App state', mutates: false, usesAdmin: true,
    async run(ctx) {
      const r = await runPreflight({ config: ctx.config, sessions: ctx.sessions, maestro: ctx.maestro })
      setValue(ctx.state, 'userApp', r.userApp)
      const chosen = resolveCollection(ctx.config.run)
      setValue(ctx.state, 'material', chosen.material)
      setValue(ctx.state, 'weightKg', chosen.weightKg)
      if (r.blocking.length) throw new Error(r.blocking.join('; '))
      const wh = await discoverWarehouse(ctx.sessions.superAdmin)
      setValue(ctx.state, 'warehouseName', wh.name)
      setValue(ctx.state, 'warehouseId', wh.id)
      const name = await readExecutiveName(ctx.sessions.superAdmin, ctx.config.executive.mobile)
      setValue(ctx.state, 'executiveName', name)
      setValue(ctx.state, 'city', ctx.config.city.name)
      return {
        label: r.warnings.length ? 'OBSERVED' : 'VERIFIED',
        detail: [...r.warnings, `User App: ${r.userApp}`, `warehouse: ${wh.name}`, `executive "${name}"`].join('; ')
      }
    }
  },
  {
    id: 'place-order', title: 'Place the order in the User App', mutates: true, usesAdmin: false,
    async run(ctx) {
      const evidence = []
      if (ctx.state.values.userApp === 'needs-closeout') evidence.push((await phone(ctx, 'user-closeout', 'customer')).debugDir)
      const r = await phone(ctx, 'user-place-order', 'customer')
      evidence.push(r.debugDir)
      return { label: 'VERIFIED', detail: `Order placed (${ctx.config.run.slot} slot, ${ctx.config.run.customerPayout} payout)`, evidence }
    }
  },
  {
    id: 'admin-sees-placed', title: 'Both admin views show the new order', mutates: false, usesAdmin: true,
    async run(ctx) {
      await expectStatusEverywhere(ctx, 'admin-sees-placed', STATUS.PLACED, ongoing(ctx))
      const sup = ctx.sessions.superAdmin
      const found = await findOrderIds(sup, { mobile: ctx.config.customer.mobile, slot: ctx.config.run.slot })
      setValue(ctx.state, 'orderId', found.orderId)
      setValue(ctx.state, 'slotId', found.slotId)
      setValue(ctx.state, 'pickupCode', await readPickupCode(sup, found))
      return { label: 'VERIFIED', detail: `Order ${found.orderId} is "${STATUS.PLACED}" in every admin view` }
    }
  },
  {
    id: 'rule-open-order', title: 'Rule: with an open order the customer cannot raise another, and can still cancel', mutates: false, usesAdmin: false,
    async run(ctx) {
      if (ctx.config.run.businessRules === false) return { label: 'OBSERVED', detail: 'Business-rule checks are switched off (run.businessRules is false)' }
      const r = await phone(ctx, 'user-rules-check', 'customer', { EXPECT_CANCEL: 'true' })
      return { label: 'VERIFIED', detail: 'No "Raise Request" while the order is open; "Cancel Pickup" is offered before an executive is assigned', evidence: [r.debugDir] }
    }
  },
  {
    id: 'assign', title: 'Assign the pickup executive in admin', mutates: true, usesAdmin: true,
    async run(ctx) {
      await assignExecutive(ctx.sessions.superAdmin, { ...ids(ctx), name: ctx.state.values.executiveName })
      await expectStatusEverywhere(ctx, 'assign', STATUS.ASSIGNED, ongoing(ctx))
      return { label: 'VERIFIED', detail: `executive "${ctx.state.values.executiveName}" assigned; every admin view shows "${STATUS.ASSIGNED}"` }
    }
  },
  {
    id: 'rule-assigned-order', title: 'Rule: once an executive is assigned the customer can no longer cancel or change the slot', mutates: false, usesAdmin: false,
    async run(ctx) {
      if (ctx.config.run.businessRules === false) return { label: 'OBSERVED', detail: 'Business-rule checks are switched off (run.businessRules is false)' }
      const r = await phone(ctx, 'user-rules-check', 'customer', { EXPECT_CANCEL: 'false' })
      return { label: 'VERIFIED', detail: '"Cancel Pickup" and "CHANGE SLOT" are gone after the executive was assigned', evidence: [r.debugDir] }
    }
  },
  {
    id: 'pickup-trip', title: 'Pickup App: out for pickup, arrived, start collection with the code', mutates: true, usesAdmin: true,
    async run(ctx) {
      const r = await phone(ctx, 'pickup-trip', 'executive')
      await expectStatusEverywhere(ctx, 'pickup-trip', STATUS.ARRIVED, ongoing(ctx))
      return { label: 'VERIFIED', detail: `Code accepted; every admin view shows "${STATUS.ARRIVED}"${edgeNote(ctx.config, 'a wrong pickup code was rejected with "Invalid code"')}`, evidence: [r.debugDir] }
    }
  },
  {
    id: 'pickup-collect', title: 'Pickup App: add the material and close the pickup', mutates: true, usesAdmin: true,
    async run(ctx) {
      // the phone part is done once: a resume after a failed admin check must not redo a pickup that is already closed
      const r = ctx.state.values.collectDone ? { debugDir: null } : await phone(ctx, 'pickup-collect', 'executive')
      setValue(ctx.state, 'collectDone', true)
      await expectStatusEverywhere(ctx, 'pickup-collect', STATUS.CLOSED, ongoing(ctx))
      const views = await readBoth(ctx, (s) => readOcc(s, ids(ctx)))
      for (const [persona, occ] of Object.entries(views)) {
        const problems = checkCollected(occ, { ...ctx.config.run, ...collection(ctx) })
        if (problems.length) throw new Error(`${persona}: ${problems.join('; ')}`)
      }
      const summary = (o) => ({ materials: o.materials, paymentMode: o.paymentMode, pickupValue: o.pickupValue, pickupCharges: o.pickupCharges, amountReceived: o.amountReceived })
      const diffs = compareAll(ctx, 'pickup-collect', Object.fromEntries(Object.entries(views).map(([k, o]) => [k, summary(o)])))
      const occ = Object.values(views)[0]
      setValue(ctx.state, 'pickupValue', occ.pickupValue)
      return {
        label: diffs.length ? 'OBSERVED' : 'VERIFIED',
        detail: `${occ.materials[0].qty} kg ${occ.materials[0].material}, value ₹${occ.pickupValue}, charges ₹${occ.pickupCharges}, received ₹${occ.amountReceived} (${occ.paymentMode})${edgeNote(ctx.config, 'closing without an order type was rejected')}${diffs.length ? `; views differ: ${diffs.join('; ')}` : ''}`,
        evidence: [r.debugDir]
      }
    }
  },
  {
    id: 'pickup-handover', title: 'Pickup App: reached at warehouse, read the unload OTP', mutates: true, usesAdmin: true,
    async run(ctx) {
      const before = await readBoth(ctx, (s) => readStock(s, ctx.state.values.warehouseId))
      setValue(ctx.state, 'stockBefore', Object.values(before)[0])
      const r = await phone(ctx, 'pickup-handover', 'executive')
      const otp = extractOtpFromHierarchy(await ctx.maestro.hierarchy())
      if (!otp) throw new Error('Could not read the unload OTP from the Pickup App screen')
      setValue(ctx.state, 'unloadOtp', otp)
      await expectStatusEverywhere(ctx, 'pickup-handover', STATUS.REACHED, ongoing(ctx))
      return { label: 'VERIFIED', detail: `Unload OTP read from the screen; every admin view shows "${STATUS.REACHED}"`, evidence: [r.debugDir] }
    }
  },
  {
    id: 'warehouse-unload', title: 'Warehouse App: verify and unload with the OTP', mutates: true, usesAdmin: true,
    async run(ctx) {
      const r = await phone(ctx, 'warehouse-unload', 'manager')
      await expectStatusEverywhere(ctx, 'warehouse-unload', STATUS.UNLOADED, { kind: 'Completed', mobile: ctx.config.customer.mobile, slot: null })
      const after = await readBoth(ctx, (s) => readStock(s, ctx.state.values.warehouseId))
      const diffs = compareAll(ctx, 'warehouse-unload', after)
      const stockAfter = Object.values(after)[0]
      setValue(ctx.state, 'stockAfter', stockAfter)
      const delta = stockDelta(ctx.state.values.stockBefore, stockAfter)
      const occ = await readOcc(ctx.sessions.superAdmin, ids(ctx))
      const cat = occ.materials[0].category
      const got = delta.categories[cat]
      if (!got || got.kg !== collection(ctx).weightKg) throw new Error(`Stock for ${cat} changed by ${got ? got.kg : 0} kg but ${collection(ctx).weightKg} kg was unloaded`)
      if (Math.abs(delta.total - occ.pickupValue) > 0.01) throw new Error(`Total stock value changed by ₹${delta.total} but the pickup value is ₹${occ.pickupValue}`)
      return {
        label: diffs.length ? 'OBSERVED' : 'VERIFIED',
        detail: `Unloaded; ${cat} +${got.kg} kg, stock value +₹${delta.total}; every admin view shows "${STATUS.UNLOADED}"${edgeNote(ctx.config, 'a wrong unload code was rejected')}${diffs.length ? `; views differ: ${diffs.join('; ')}` : ''}`,
        evidence: [r.debugDir]
      }
    }
  },
  {
    id: 'customer-closeout', title: 'User App: tip, payment confirmation and rating', mutates: true, usesAdmin: true,
    async run(ctx) {
      const r = await phone(ctx, 'user-closeout', 'customer')
      const stars = await readBoth(ctx, (s) => waitForStars(s, 5, () => readRatingStars(s, ids(ctx))))
      const diffs = compareAll(ctx, 'customer-closeout', stars)
      return { label: diffs.length ? 'OBSERVED' : 'VERIFIED', detail: 'Customer confirmed the order and rated 5 stars; every admin view shows 5 filled stars', evidence: [r.debugDir] }
    }
  },
  {
    // runs even when an earlier step failed. A stopped run keeps its order so --resume can carry on from the failed step;
    // cancelling it (config run.cancelOnStop or --cancel-on-stop) is for runs you are abandoning
    id: 'cancel-leftover-order', title: 'Cleanup: the QA customer\'s order if the run left it open', mutates: true, usesAdmin: true, always: true,
    async run(ctx) {
      const keep = !ctx.config.run?.cancelOnStop
      const r = await cancelCustomerOrders(ctx.sessions.superAdmin, ctx.config.customer.mobile, { keep, ...(ctx.orderTools ?? {}) })
      if (r.kept?.length) {
        const id = String(ctx.runDir).split('/').filter(Boolean).pop()
        return { label: 'OBSERVED', detail: `Order ${r.kept.join(', ')} left open so the run can continue: ecocrew order b2c --resume ${id} (or add --cancel-on-stop to cancel it instead). A new run cannot start while it is open.` }
      }
      return { label: 'VERIFIED', detail: r.cancelled ? `Cancelled ${r.cancelled} open order(s) left by this run: ${r.ids.join(', ')}` : 'No open order left, nothing to cancel' }
    }
  },
  {
    id: 'report', title: 'Write the report', mutates: false, usesAdmin: false,
    async run(ctx) {
      const secrets = ctx.secrets ?? []
      const path = writeReport(ctx.state, ctx.runDir, { secrets })
      saveState(ctx.state, ctx.runDir, secrets)
      return { label: 'VERIFIED', detail: `Report written to ${path}` }
    }
  }
]

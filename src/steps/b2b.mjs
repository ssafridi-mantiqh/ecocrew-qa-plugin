/** The steps of the B2B order flow: register and approve a business, place its order, assign, collect, check what the admin shows. */
import { setValue, saveState } from '../state.mjs'
import { writeReport } from '../report.mjs'
import { pushQaImage } from '../qa-image.mjs'
import { readExecutiveName } from '../admin/checks.mjs'
import {
  approveBusiness, assignB2bExecutive, businessIsActive, businessIsPending, cancelCustomerB2bOrders, findB2bOrders, openB2bOrders, waitForB2bStage
} from '../admin/b2b-order.mjs'
import { b2cSteps, phone, edgeNote } from './b2c.mjs'

const fromB2c = (id) => b2cSteps.find((s) => s.id === id)

/** The business, material and weight this run uses: configured under `business` and `run.b2b*`, else safe QA defaults. */
export function b2bPlan(config, runId) {
  const tag = String(runId ?? Date.now().toString(36)).replace(/[^a-z0-9]/gi, '').slice(-5)
  const b = config.business ?? {}
  const name = b.name ?? `QA Business ${tag.replace(/[0-9]/g, (d) => 'abcdefghij'[d])}`
  return {
    name,
    reuse: Boolean(b.name),
    upiId: b.upiId ?? `${name.replace(/[^a-z]/gi, '').toLowerCase()}@okaxis`,
    addressLine: b.addressLine ?? name,
    material: config.run.b2bMaterial ?? 'Newspapers',
    weightKg: config.run.b2bWeightKg ?? 3,
    ratePerKg: config.run.b2bRatePerKg ?? null
  }
}

/** Problems with a closed B2B order against what the executive entered. `ratePerKg` (optional) is the ₹/kg the business rate card gives that material. */
export function checkB2bCollected(order, { weightKg, executivePayment, ratePerKg = null }) {
  const problems = []
  if (order.stage !== 'closed') problems.push(`Order is "${order.stage}" but "closed" was expected`)
  if (order.paymentMode.toLowerCase() !== String(executivePayment).toLowerCase()) problems.push(`Payment mode is "${order.paymentMode}" but "${executivePayment}" was chosen`)
  if (!(order.amountReceived > 0)) problems.push('Amount received is not above zero')
  else if (ratePerKg !== null) {
    const expected = weightKg * ratePerKg - order.pickupCharge
    if (Math.abs(order.amountReceived - weightKg * ratePerKg) > 0.01 && Math.abs(order.amountReceived - expected) > 0.01) {
      problems.push(`Amount received is ₹${order.amountReceived} but ${weightKg} kg at ₹${ratePerKg}/kg is ₹${weightKg * ratePerKg}`)
    }
  }
  return problems
}

const sessions = (ctx) => Object.values(ctx.sessions)
const who = (ctx) => ({ mobile: ctx.config.customer.mobile, city: ctx.config.city.name, business: ctx.state.values.businessName })
const orderIds = (ctx) => ({ orderId: ctx.state.values.orderId, slotId: ctx.state.values.slotId })

async function expectStageEverywhere(ctx, stage) {
  let order = null
  for (const s of sessions(ctx)) order = await waitForB2bStage(s, who(ctx), stage)
  return order
}

export const b2bSteps = [
  fromB2c('doctor'),
  {
    id: 'preflight-b2b', title: 'Preflight: city, executive, the business, open B2B orders', mutates: false, usesAdmin: true,
    async run(ctx) {
      const plan = b2bPlan(ctx.config, ctx.state.runId)
      const sup = ctx.sessions.superAdmin
      const open = openB2bOrders(await findB2bOrders(sup, { mobile: ctx.config.customer.mobile, city: ctx.config.city.name }))
      if (open.length) throw new Error(`The QA customer already has an open B2B order (${open.map((o) => o.id).join(', ')}): finish or cancel it first`)
      const exists = plan.reuse && (await businessIsActive(sup, { name: plan.name, city: ctx.config.city.name }))
      setValue(ctx.state, 'businessName', plan.name)
      setValue(ctx.state, 'businessUpi', plan.upiId)
      setValue(ctx.state, 'businessAddress', plan.addressLine)
      setValue(ctx.state, 'businessExists', Boolean(exists))
      setValue(ctx.state, 'b2bMaterial', plan.material)
      setValue(ctx.state, 'b2bWeightKg', plan.weightKg)
      setValue(ctx.state, 'executiveName', await readExecutiveName(sup, ctx.config.executive.mobile))
      setValue(ctx.state, 'city', ctx.config.city.name)
      return { label: 'VERIFIED', detail: `${exists ? `Reusing approved business "${plan.name}"` : `New business "${plan.name}" will be registered`}; executive: ${ctx.state.values.executiveName}; no open B2B order` }
    }
  },
  {
    id: 'register-business', title: 'User App: register a business', mutates: true, usesAdmin: false,
    async run(ctx) {
      const v = ctx.state.values
      if (v.businessExists) return { label: 'OBSERVED', detail: `Business "${v.businessName}" is already approved, registration skipped` }
      await pushQaImage({ exec: ctx.exec, device: ctx.maestro.device, runId: ctx.state.runId })
      const r = await phone(ctx, 'user-business-register', 'customer', {
        BUSINESS_NAME: v.businessName, CITY: ctx.config.city.name, UPI_ID: v.businessUpi, ADDRESS_LINE: v.businessAddress
      })
      return { label: 'VERIFIED', detail: `Business "${v.businessName}" registered; the app shows "Thank You For Your submission" with the details`, evidence: [r.debugDir] }
    }
  },
  {
    id: 'approve-business', title: 'Admin: the business waits under Pending and is approved', mutates: true, usesAdmin: true,
    async run(ctx) {
      const v = ctx.state.values
      if (v.businessExists) return { label: 'OBSERVED', detail: `Business "${v.businessName}" was already approved` }
      const sup = ctx.sessions.superAdmin
      const city = ctx.config.city.name
      if (!(await businessIsPending(sup, { name: v.businessName, city }))) throw new Error(`"${v.businessName}" is not on the Pending businesses list after registering`)
      await approveBusiness(sup, { name: v.businessName, city })
      return { label: 'VERIFIED', detail: `"${v.businessName}" was Pending, then Active after approval` }
    }
  },
  {
    id: 'place-b2b-order', title: 'User App: switch to the business profile and place a one-time pickup', mutates: true, usesAdmin: false,
    async run(ctx) {
      const r = await phone(ctx, 'user-business-place-order', 'customer', { BUSINESS_NAME: ctx.state.values.businessName })
      return { label: 'VERIFIED', detail: `One-time pickup placed for "${ctx.state.values.businessName}" (${ctx.config.run.slot} slot)`, evidence: [r.debugDir] }
    }
  },
  {
    id: 'admin-sees-placed-b2b', title: 'Both admin views show the new B2B order', mutates: false, usesAdmin: true,
    async run(ctx) {
      const order = await expectStageEverywhere(ctx, 'placed')
      setValue(ctx.state, 'orderId', order.id)
      setValue(ctx.state, 'slotId', order.slotId)
      setValue(ctx.state, 'slotName', order.slot)
      return { label: 'VERIFIED', detail: `B2B order ${order.id} is placed for "${order.business}" in every admin view` }
    }
  },
  {
    id: 'rule-open-b2b-order', title: 'Rule: the open business order can be cancelled before an executive is assigned', mutates: false, usesAdmin: false,
    async run(ctx) {
      if (ctx.config.run.businessRules === false) return { label: 'OBSERVED', detail: 'Business-rule checks are switched off (run.businessRules is false)' }
      const r = await phone(ctx, 'user-business-rules-check', 'customer', { EXPECT_CANCEL: 'true', BUSINESS_NAME: ctx.state.values.businessName })
      return { label: 'VERIFIED', detail: '"Cancel Pickup" and "Edit Pickup" are offered while no executive is assigned', evidence: [r.debugDir] }
    }
  },
  {
    id: 'assign-b2b', title: 'Assign the pickup executive on the B2B details page', mutates: true, usesAdmin: true,
    async run(ctx) {
      await assignB2bExecutive(ctx.sessions.superAdmin, { ...orderIds(ctx), name: ctx.state.values.executiveName, city: ctx.config.city.name, mobile: ctx.config.customer.mobile, slot: ctx.state.values.slotName ?? ctx.config.run.slot, business: ctx.state.values.businessName })
      const order = await expectStageEverywhere(ctx, 'assigned')
      return { label: 'VERIFIED', detail: `${order.executive} assigned; every admin view shows the order as assigned` }
    }
  },
  {
    id: 'rule-assigned-b2b-order', title: 'Rule: once an executive is assigned the business order can no longer be cancelled or edited', mutates: false, usesAdmin: false,
    async run(ctx) {
      if (ctx.config.run.businessRules === false) return { label: 'OBSERVED', detail: 'Business-rule checks are switched off (run.businessRules is false)' }
      const r = await phone(ctx, 'user-business-rules-check', 'customer', { EXPECT_CANCEL: 'false', BUSINESS_NAME: ctx.state.values.businessName })
      return { label: 'VERIFIED', detail: '"Cancel Pickup" and "Edit Pickup" are gone and the assigned executive is shown', evidence: [r.debugDir] }
    }
  },
  {
    id: 'pickup-business-collect', title: 'Pickup App: collect the business order and close it', mutates: true, usesAdmin: true,
    async run(ctx) {
      const v = ctx.state.values
      // the phone part runs once: a resume after a failed admin check must not redo a closed pickup
      const r = v.collectDone ? { debugDir: null } : await phone(ctx, 'pickup-business-collect', 'executive', { MATERIAL: v.b2bMaterial, WEIGHT_KG: String(v.b2bWeightKg) })
      setValue(ctx.state, 'collectDone', true)
      const problems = []
      let order = null
      for (const s of sessions(ctx)) {
        order = await waitForB2bStage(s, who(ctx), 'closed')
        problems.push(...checkB2bCollected(order, { weightKg: v.b2bWeightKg, executivePayment: ctx.config.run.executivePayment, ratePerKg: ctx.config.run.b2bRatePerKg ?? null }).map((p) => `${s.persona}: ${p}`))
      }
      if (problems.length) throw new Error(problems.join('; '))
      const rate = ctx.config.run.b2bRatePerKg
      return {
        label: rate ? 'VERIFIED' : 'OBSERVED',
        detail: `${v.b2bWeightKg} kg ${v.b2bMaterial} collected, ₹${order.amountReceived} received (${order.paymentMode}); every admin view shows "closed"${rate ? '' : '; amount not checked against a rate (set run.b2bRatePerKg: the B2B rate card page is not open to Super Admin)'}${edgeNote(ctx.config, 'closing without an order type is not tested for business orders')}`,
        evidence: [r.debugDir].filter(Boolean)
      }
    }
  },
  {
    // runs even when an earlier step failed; a stopped run keeps its order so --resume can carry on (cancelOnStop abandons it)
    id: 'cancel-leftover-b2b-order', title: "Cleanup: the QA customer's B2B order if the run left it open", mutates: true, usesAdmin: true, always: true,
    async run(ctx) {
      const keep = !ctx.config.run?.cancelOnStop
      const r = await cancelCustomerB2bOrders(ctx.sessions.superAdmin, { mobile: ctx.config.customer.mobile, city: ctx.config.city.name }, { keep })
      if (r.kept?.length) {
        const id = String(ctx.runDir).split('/').filter(Boolean).pop()
        return { label: 'OBSERVED', detail: `B2B order ${r.kept.join(', ')} left open so the run can continue: ecocrew-qa run b2b --resume ${id} (or add --cancel-on-stop to cancel it). A new run cannot start while it is open.` }
      }
      return { label: 'VERIFIED', detail: r.cancelled ? `Cancelled ${r.cancelled} open B2B order(s): ${r.ids.join(', ')}` : 'No open B2B order left, nothing to cancel' }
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

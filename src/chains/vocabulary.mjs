/** The closed set of step verbs a chain file may use. Each verb is async (ctx, args, {session, app, persona}) => value. */
import { readRateCard } from '../admin/ratecard.mjs'
import { readItemPicker } from './picker.mjs'
import { readPaymentModes, readNgos } from '../admin/payments.mjs'
import { parsePayoutOptions } from './payout.mjs'
import { runMaestroFlow } from '../maestro.mjs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { readRoleModules, readSidebar, probeUrl, expectedSidebar } from '../admin/roles.mjs'

/** Marks a verb that works on pages without a city selector (HQ pages), so the runner skips the city step before it. */
const hq = (fn) => Object.assign(fn, { hq: true })

export const VOCABULARY = {
  /** Visible rate-card items of visible categories; args.withCategories adds the visible category names. */
  'read-ratecard': async (ctx, args, { session }) => {
    const { items, categories } = await readRateCard(session, { city: ctx.config.city.name })
    return args.withCategories ? [...items, ...categories] : items
  },
  /** Every name in the Pickup App's item picker (the app must be on the Complete Pickup screen). */
  'read-item-picker': async (ctx) => {
    const device = ctx.maestro.device
    return readItemPicker({
      hierarchy: () => ctx.maestro.hierarchy(),
      swipe: () => ctx.exec('adb', ['-s', device, 'shell', 'input', 'swipe', '540', '1700', '540', '500', '400']),
      swipeBack: () => ctx.exec('adb', ['-s', device, 'shell', 'input', 'swipe', '540', '500', '540', '1700', '400'])
    })
  },
  /** The sidebar entries the sub-admin's role should produce (args.role, else the configured sub-admin role), read from Admin users > Roles. */
  'read-role': hq(async (ctx, args, { session }) => expectedSidebar(await readRoleModules(session, args.role ?? ctx.config.personas.subAdmin?.role))),
  /** The labels in the signed-in persona's sidebar, read on the dashboard. */
  'read-sidebar': async (ctx, args, { session }) => {
    await session.goto('/dashboard')
    return readSidebar(session)
  },
  /** The paths (args.paths) that still load when typed directly as this persona: should be none for modules the role lacks. */
  'probe-urls': hq(async (ctx, args, { session }) => {
    const leaked = []
    for (const path of args.paths) if ((await probeUrl(session, path)) === 'loads') leaked.push(path)
    return leaked
  }),
  /** Active payment modes a customer can choose (Cash is executive-only). */
  'read-payment-modes': hq(async (ctx, args, { session }) => readPaymentModes(session)),
  /** Names of NGOs whose visibility is ON. */
  'read-ngos': hq(async (ctx, args, { session }) => readNgos(session)),
  /**
   * Runs the User App up to the payout screen (nothing is confirmed, no order is created), reads the options and keeps the
   * NGO shown for 'read-payout-ngo'. The customer must have no open order.
   */
  'read-payout-options': async (ctx) => {
    const r = await runMaestroFlow({
      maestroBin: ctx.maestro.bin, device: ctx.maestro.device, exec: ctx.exec,
      flow: join(fileURLToPath(new URL('../../flows/maestro/', import.meta.url)), 'user-payout-options.yaml'),
      env: { PHONE: ctx.config.customer.mobile, OTP: ctx.env.ECOCREW_CUSTOMER_OTP, SLOT: ctx.config.run.slot },
      debugDir: join(ctx.runDir, 'maestro', 'user-payout-options')
    })
    if (!r.passed) throw new Error(`Phone flow user-payout-options stopped at: ${r.failedStep ?? 'unknown step'} (is an earlier order still open?)`)
    const parsed = parsePayoutOptions(await ctx.maestro.hierarchy())
    ctx.state.values.payoutNgo = parsed.ngo
    return parsed.options
  },
  /** The NGO the donation option names (run after read-payout-options). */
  'read-payout-ngo': async (ctx) => (ctx.state.values.payoutNgo ? [ctx.state.values.payoutNgo] : [])
}

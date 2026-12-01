/** The closed set of step verbs a chain file may use. Each verb is async (ctx, args, {session, app, persona}) => value. */
import { readRateCard } from '../admin/ratecard.mjs'
import { readItemPicker } from './picker.mjs'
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
  })
}

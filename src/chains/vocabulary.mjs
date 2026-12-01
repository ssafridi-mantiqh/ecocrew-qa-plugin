/** The closed set of step verbs a chain file may use. Each verb is async (ctx, args, {session, app, persona}) => value. */
import { readRateCard } from '../admin/ratecard.mjs'
import { readItemPicker } from './picker.mjs'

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
  }
}

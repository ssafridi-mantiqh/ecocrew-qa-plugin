/** Chain arguments may name config-driven values as {{city}}, {{comparisonCity}} or {{group}}, so no chain hardcodes a sandbox name. */
import { NeedsHuman } from '../human-gate.mjs'
import { pathsForLabels } from '../admin/scenarios.mjs'

const input = (id, reason, resume) => new NeedsHuman({ id, kind: 'input', reason, willDo: 'use the value you give', resume })

const RESOLVERS = {
  /** Routes for what this persona's live sidebar shows (needs the inventory read at run start). */
  visiblePaths(ctx) {
    const mine = ctx.state?.inventory?.personas?.[ctx.persona]
    if (!mine?.readable) throw new Error(`The ${ctx.persona} sidebar was not read, so the visible pages are unknown`)
    return pathsForLabels(mine.labels, ctx.routes ?? {})
  },
  // the configured city, else the one the admin header showed at run start (state.headerCity)
  city: (ctx) => ctx.config.city?.name || ctx.state?.headerCity || '',
  async comparisonCity(ctx) {
    const set = ctx.config.city?.comparisonName
    if (set) return set
    const options = ctx.cityOptions ? await ctx.cityOptions() : []
    const mine = ctx.config.city?.name || ctx.state?.headerCity
    const pick = options.find((c) => c && c !== mine)
    if (!pick) throw input('input:comparisonCity', 'This check compares two cities and only one is available', 'set city.comparisonName in your config to another city and run again')
    ;(ctx.autoPicked ??= {}).comparisonCity = pick
    return pick
  },
  async group(ctx) {
    const g = ctx.config.customer?.group
    if (g) return g
    const found = ctx.customerGroup ? await ctx.customerGroup() : null
    if (!found) throw input('input:group', "This check needs the service group the customer's address belongs to, and the customer's orders do not show it", "set customer.group in your config (the group shown under Master directory > Groups / Pincodes for the customer's pincode) and run again")
    ;(ctx.autoPicked ??= {}).group = found
    return found
  }
}

async function one(value, ctx) {
  if (typeof value === 'string') {
    const m = /^\{\{(\w+)\}\}$/.exec(value.trim())
    if (m) {
      if (!RESOLVERS[m[1]]) throw new Error(`Unknown placeholder {{${m[1]}}} (known: ${Object.keys(RESOLVERS).join(', ')})`)
      return RESOLVERS[m[1]](ctx)
    }
    if (/\{\{\w+\}\}/.test(value)) throw new Error(`Unknown placeholder in "${value}": a placeholder must be the whole value`)
    return value
  }
  if (Array.isArray(value)) return Promise.all(value.map((v) => one(v, ctx)))
  if (value && typeof value === 'object') return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await one(v, ctx)])))
  return value
}

export const resolveArgs = (args, ctx) => one(args, ctx)

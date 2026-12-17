/**
 * Chain arguments may name values as {{input.<id>}} (declared under the chain's `inputs:`), or with the older short names {{city}},
 * {{comparisonCity}}, {{group}} and {{visiblePaths}}, so no chain hardcodes a sandbox name. A value the tester gave for the run (intake,
 * --set or --inputs) wins; otherwise the input's default: a literal, or a named default (config, else the live admin, resolved below).
 */
import { NeedsHuman } from '../human-gate.mjs'
import { pathsForLabels } from '../admin/scenarios.mjs'
import { INPUT_KINDS, displayValue } from '../inputs/kinds.mjs'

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
    // the run's own city: the one the tester gave, else the configured one, else the header's
    const mine = ctx.inputs?.city || ctx.config.city?.name || ctx.state?.headerCity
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

const SOURCE = { given: 'given for this run', literal: 'the chain default', named: (from) => `default (${from})` }

/**
 * Notes which value a placeholder took and where it came from, for the report and inputs.json. run_state.json keeps this, so a mobile is
 * kept masked here; a mobile the tester gave is saved whole only in the run's own inputs.json.
 */
function record(ctx, id, kind, value, source) {
  if (!ctx.state) return value
  ;(ctx.state.inputsUsed ??= {})[id] = { kind, value: INPUT_KINDS[kind]?.masked ? displayValue(kind, value) : value, source }
  return value
}

/** The value of one input: the tester's, else the declared default. A chain with no declaration (older callers) uses the named resolver. */
async function inputValue(id, ctx) {
  const decl = (ctx.declared ?? []).find((i) => i.id === id)
  if (ctx.inputs && Object.hasOwn(ctx.inputs, id)) return record(ctx, id, decl?.kind, ctx.inputs[id], SOURCE.given)
  if (!decl) {
    if (!RESOLVERS[id]) throw new Error(`Unknown placeholder {{${id}}} (known: ${Object.keys(RESOLVERS).join(', ')}, or {{input.<id>}} declared under inputs)`)
    return RESOLVERS[id](ctx)
  }
  const d = decl.default
  if (d && typeof d === 'object' && !Array.isArray(d) && Object.hasOwn(d, 'from')) return record(ctx, id, decl.kind, await RESOLVERS[d.from](ctx), SOURCE.named(d.from))
  if (d !== undefined) return record(ctx, id, decl.kind, d, SOURCE.literal)
  throw input(`input:${id}`, `This check needs a value for "${id}" (${decl.question})`, `run ecocrew intake for this check, or pass --set ${id}=<value>, and run again`)
}

async function one(value, ctx) {
  if (typeof value === 'string') {
    const m = /^\{\{\s*(input\.)?(\w+)\s*\}\}$/.exec(value.trim())
    if (m) return inputValue(m[2], ctx)
    if (/\{\{\s*(input\.)?\w+\s*\}\}/.test(value)) throw new Error(`Unknown placeholder in "${value}": a placeholder must be the whole value`)
    return value
  }
  if (Array.isArray(value)) return Promise.all(value.map((v) => one(v, ctx)))
  if (value && typeof value === 'object') return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await one(v, ctx)])))
  return value
}

export const resolveArgs = (args, ctx) => one(args, ctx)

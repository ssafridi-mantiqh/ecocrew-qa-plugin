/**
 * Chain `inputs:`: the values a chain needs from the tester, declared so the intake can ask for them and the runner can fill
 * `{{input.<id>}}` placeholders. The four older placeholders ({{city}}, {{comparisonCity}}, {{group}}, {{visiblePaths}}) are short for
 * `{{input.<same id>}}` and must be declared too; their defaults come from config or the live admin, as before (named defaults below).
 */
import { INPUT_KINDS, KIND_NAMES, KIND_FILTERS, ORDER_STATUSES, checkValue } from './kinds.mjs'

/**
 * Defaults a chain can name with `default: { from: <name> }`: the config value, else what the live admin shows (resolved at run time in
 * src/chains/args.mjs). `ask` = a missing config value is a question for a person before the run (the requirement gate says so).
 */
export const NAMED_DEFAULTS = Object.freeze({
  city: { kind: 'city', fromConfig: (c) => c.city?.name || null, describe: 'city.name in your config, else the city the admin header shows' },
  comparisonCity: { kind: 'city', fromConfig: (c) => c.city?.comparisonName || null, describe: 'city.comparisonName in your config, else the first other city in the city selector' },
  group: { kind: 'group', fromConfig: (c) => c.customer?.group || null, describe: "customer.group in your config, else the group on the QA customer's latest order", ask: { what: 'customer.group', fix: "Name the service group the customer's address belongs to" } },
  visiblePaths: { kind: 'paths', fromConfig: () => null, describe: "every page this login's sidebar shows" }
})

/** The older placeholder names, written without `input.`. */
export const SHORT_PLACEHOLDERS = Object.keys(NAMED_DEFAULTS)

const PLACEHOLDER = /\{\{\s*(input\.)?(\w+)\s*\}\}/g

/** Every placeholder in a chain's steps and cleanup, as { id, written } (written = the text as it stands, for messages). */
export function placeholdersIn(chain) {
  const found = []
  for (const m of JSON.stringify([chain?.steps ?? [], chain?.cleanup ?? []]).matchAll(PLACEHOLDER)) found.push({ id: m[2], long: Boolean(m[1]), written: m[0] })
  return found
}

const isNamedDefault = (d) => d !== null && typeof d === 'object' && !Array.isArray(d) && Object.hasOwn(d, 'from')

/** Problems in one chain's `inputs:` and its placeholders; empty when sound. */
export function validateInputs(chain) {
  const errors = []
  const inputs = chain?.inputs
  if (inputs !== undefined && !Array.isArray(inputs)) return ['inputs must be a list (each with id, kind and question)']
  const ids = new Set()
  for (const [i, input] of (inputs ?? []).entries()) {
    const at = `inputs ${i + 1}${input?.id ? ` (${input.id})` : ''}`
    if (!input || typeof input !== 'object') { errors.push(`${at}: must be a map with id, kind and question`); continue }
    if (!/^[A-Za-z]\w*$/.test(String(input.id ?? ''))) errors.push(`${at}: id must be a word (letters, digits, _)`)
    else if (ids.has(input.id)) errors.push(`${at}: id "${input.id}" is declared twice`)
    else ids.add(input.id)
    if (!KIND_NAMES.includes(input.kind)) errors.push(`${at}: unknown kind "${input.kind}" (use ${KIND_NAMES.join(', ')})`)
    if (!String(input.question ?? '').trim()) errors.push(`${at}: needs a question, asked as written`)
    if (input.ask !== undefined && typeof input.ask !== 'boolean') errors.push(`${at}: ask must be true or false`)
    for (const key of Object.keys(input)) if (!['id', 'kind', 'question', 'default', 'filter', 'ask'].includes(key)) errors.push(`${at}: unknown key "${key}"`)
    if (input.default !== undefined) {
      if (isNamedDefault(input.default)) {
        const named = NAMED_DEFAULTS[input.default.from]
        if (!named) errors.push(`${at}: default from "${input.default.from}" is not known (use ${SHORT_PLACEHOLDERS.join(', ')})`)
        else if (KIND_NAMES.includes(input.kind) && named.kind !== input.kind) errors.push(`${at}: default from ${input.default.from} gives a ${named.kind}, not a ${input.kind}`)
      } else if (KIND_NAMES.includes(input.kind)) {
        const got = checkValue(input.kind, input.default)
        if (got.error) errors.push(`${at}: default ${JSON.stringify(input.default)}: ${got.error}`)
      }
    } else if (input.ask === false) errors.push(`${at}: ask: false needs a default, or nothing would fill it`)
    if (input.filter !== undefined) {
      if (!input.filter || typeof input.filter !== 'object' || Array.isArray(input.filter)) errors.push(`${at}: filter must be a map`)
      else {
        const allowed = ['not', ...(KIND_FILTERS[input.kind] ?? [])]
        for (const key of Object.keys(input.filter)) if (!allowed.includes(key)) errors.push(`${at}: filter "${key}" does not apply to kind ${input.kind} (allowed: ${allowed.join(', ')})`)
        if (input.filter.status !== undefined && !ORDER_STATUSES.includes(input.filter.status)) errors.push(`${at}: filter status must be one of ${ORDER_STATUSES.join(', ')}`)
      }
    }
  }
  for (const input of inputs ?? []) {
    const not = input?.filter?.not
    if (not !== undefined && (not === input.id || !ids.has(not))) errors.push(`inputs (${input.id}): filter not: "${not}" must name another input of this chain`)
  }
  const used = new Set()
  for (const p of placeholdersIn(chain)) {
    if (!p.long && !SHORT_PLACEHOLDERS.includes(p.id)) errors.push(`placeholder ${p.written}: write {{input.${p.id}}} and declare ${p.id} under inputs`)
    else if (!ids.has(p.id)) errors.push(`placeholder ${p.written} is not declared under inputs`)
    used.add(p.id)
  }
  for (const id of ids) if (!used.has(id)) errors.push(`inputs (${id}): declared but no step uses {{input.${id}}}`)
  return errors
}

/**
 * The inputs of several chains as one list, in first-seen order: the same id must be the same kind everywhere (one run, one value per
 * id). Each entry carries the chains that use it. Throws naming both chains when kinds differ.
 */
export function mergeInputs(chains) {
  const byId = new Map()
  for (const chain of chains) {
    for (const input of chain.inputs ?? []) {
      const seen = byId.get(input.id)
      if (!seen) { byId.set(input.id, { ...input, chains: [chain.id] }); continue }
      if (seen.kind !== input.kind) throw new Error(`Input "${input.id}" is a ${seen.kind} in ${seen.chains[0]} but a ${input.kind} in ${chain.id}: give one of them another id`)
      seen.chains.push(chain.id)
      // one question for both: the input is asked if any chain asks it
      if (input.ask !== false) delete seen.ask
    }
  }
  return [...byId.values()]
}

/** Plain words for an input's default, for questions and the requirement gate. */
export function describeDefault(input) {
  if (input.default === undefined) return null
  if (isNamedDefault(input.default)) return NAMED_DEFAULTS[input.default.from]?.describe ?? null
  return Array.isArray(input.default) ? input.default.join(', ') : String(input.default)
}

/** The default an input has before the run starts (config or literal), or null when only the live admin can answer it. */
export function offlineDefault(input, config) {
  if (input.default === undefined) return null
  if (isNamedDefault(input.default)) return NAMED_DEFAULTS[input.default.from]?.fromConfig(config ?? {}) ?? null
  return input.default
}

export { isNamedDefault, INPUT_KINDS }

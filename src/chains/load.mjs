/** Chain files (YAML): load, validate and select by module. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'
import { validateInputs, mergeInputs } from '../inputs/declare.mjs'

export const MODULES = [
  'rate-card', 'roles', 'cities', 'warehouses', 'groups', 'executives', 'managers', 'payment-modes',
  'ngos', 'orders', 'stock', 'dashboard', 'settlements', 'user-app', 'pickup-app', 'warehouse-app',
  // one per Web Admin sidebar module the first sixteen did not name (docs/GOAL.md); `orders` means B2C pickup orders
  'admin-users', 'users', 'businesses', 'slots', 'feeds', 'b2b-orders', 'ecostore', 'customer-issues',
  'configuration', 'cancel-reasons', 'drives', 'festive-offers', 'faqs', 'rzp-ledger', 'drivers', 'b2b-rate-card'
]

/** Modules web-admin hides from every admin (constant.js HIDDEN_MODULE_KEYS: driver, b2b_rate_card); counted again when shown. */
export const HIDDEN_MODULES = ['drivers', 'b2b-rate-card']

/** The modules that are Web Admin pages an admin can open (not the phone apps, not hidden ones), for the coverage percentage. */
export const ADMIN_MODULES = MODULES.filter((m) => !['user-app', 'pickup-app', 'warehouse-app', ...HIDDEN_MODULES].includes(m))

/** journey: follows one change across screens, apps or modules. audit: crawls pages and checks they behave (run once for the whole site by `ecocrew audit`). */
export const KINDS = ['journey', 'audit']

/** Verbs that only crawl pages. A chain that uses one is an audit, so a module run can never turn into a site crawl. */
export const CRAWL_VERBS = [
  'check-list-pages', 'check-navigation', 'check-refresh-safe', 'check-a11y-basics', 'check-session-expiry',
  'check-search-probes', 'check-list-filters', 'check-field-validation', 'check-numeric-validation', 'check-dashboard-exports', 'check-api-failure-handled', 'rbac-route-sweep'
]

export const EXPECT_OPERATORS = ['same-items', 'equals', 'subset-of', 'visible', 'not-visible', 'empty', 'differs']

const verbsOf = (vocabulary) => (Array.isArray(vocabulary) ? vocabulary : Object.keys(vocabulary))

function validateStep(step, n, verbs, where) {
  const errors = []
  const label = `${where} step ${n}`
  if (step?.expect !== undefined) {
    if (!EXPECT_OPERATORS.includes(step.expect)) errors.push(`${label}: unknown expectation "${step.expect}" (use ${EXPECT_OPERATORS.join(', ')})`)
    if (!step.explain) errors.push(`${label}: an expectation needs an explain text, so a failure names the broken link`)
    return errors
  }
  if (!step || (step.admin === undefined && step.app === undefined)) {
    errors.push(`${label}: needs admin, app or expect`)
    return errors
  }
  if (!verbs.includes(step.do)) errors.push(`${label}: unknown verb "${step.do}"`)
  return errors
}

/** Error messages for one chain; empty when valid. */
export function validateChain(chain, vocabulary) {
  const errors = []
  const verbs = verbsOf(vocabulary)
  for (const key of ['id', 'title']) if (!chain?.[key]) errors.push(`missing ${key}`)
  if (!KINDS.includes(chain?.kind)) errors.push(`kind must be ${KINDS.join(' or ')}`)
  else if (chain.kind === 'journey') {
    const crawl = (chain.steps ?? []).map((s) => s?.do).filter((v) => CRAWL_VERBS.includes(v))
    if (crawl.length) errors.push(`a journey cannot use the page-crawl verb ${[...new Set(crawl)].join(', ')}: make it kind: audit`)
  }
  if (!Array.isArray(chain?.connects) || chain.connects.length === 0) errors.push('connects must list at least one module')
  for (const m of chain?.connects ?? []) if (!MODULES.includes(m)) errors.push(`connects: unknown module "${m}" (known: ${MODULES.join(', ')})`)
  if (!chain?.needs || !Array.isArray(chain.needs.personas)) errors.push('needs.personas must be a list')
  // only the personas listed here are signed in for a run, so a step's admin: must be one of them
  else for (const p of new Set([...(chain.steps ?? []), ...(chain.cleanup ?? [])].map((st) => st?.admin).filter(Boolean))) if (!chain.needs.personas.includes(p)) errors.push(`a step runs as admin: ${p}, which needs.personas does not list (that login would not be opened)`)
  if (chain?.tags !== undefined && !(Array.isArray(chain.tags) && chain.tags.every((t) => typeof t === 'string'))) errors.push('tags must be a list of words (for example: franchise, rbac)')
  if (!Array.isArray(chain?.steps)) errors.push('steps must be a list')
  else chain.steps.forEach((s, i) => errors.push(...validateStep(s, i + 1, verbs, 'steps')))
  if (chain?.known !== undefined && !String(chain.known).trim()) errors.push('known must say why (for example: dashboard is under development)')
  if (chain?.leaves !== undefined && !String(chain.leaves).trim()) errors.push('leaves must say what remains (for example: a blocked QA- executive)')
  if (chain?.needs?.mutates && !(Array.isArray(chain.cleanup) && chain.cleanup.length)) errors.push('a chain with needs.mutates must have a cleanup')
  errors.push(...validateInputs(chain))
  ;(chain?.cleanup ?? []).forEach((s, i) => {
    errors.push(...validateStep(s, i + 1, verbs, 'cleanup'))
    if (!s?.how) errors.push(`cleanup step ${i + 1}: needs a how text telling a person how to undo it by hand`)
  })
  return errors
}

/** All *.yaml chains in a directory, validated. Throws naming the file on any problem. */
export function loadChains(dir, vocabulary) {
  const chains = []
  const seen = new Map()
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.yaml')).sort()) {
    const chain = parse(readFileSync(join(dir, file), 'utf8'))
    const errors = validateChain(chain, vocabulary)
    if (errors.length) throw new Error(`${file}: ${errors.join('; ')}`)
    if (seen.has(chain.id)) throw new Error(`Duplicate chain id "${chain.id}" in ${seen.get(chain.id)} and ${file}`)
    seen.set(chain.id, file)
    chains.push(chain)
  }
  // one run holds one value per input id, so an id means the same kind in every chain
  mergeInputs(chains)
  return chains
}

/** The chains that name this module in `connects`. */
export const chainsForModule = (chains, moduleName) => chains.filter((c) => c.connects.includes(moduleName))

export const journeysOf = (chains) => chains.filter((c) => c.kind === 'journey')
export const auditsOf = (chains) => chains.filter((c) => c.kind === 'audit')

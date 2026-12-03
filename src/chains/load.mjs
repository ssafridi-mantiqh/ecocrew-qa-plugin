/** Chain files (YAML): load, validate and select by module. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'

export const MODULES = [
  'rate-card', 'roles', 'cities', 'warehouses', 'groups', 'executives', 'managers', 'payment-modes',
  'ngos', 'orders', 'stock', 'dashboard', 'settlements', 'user-app', 'pickup-app', 'warehouse-app'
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
  if (!Array.isArray(chain?.connects) || chain.connects.length === 0) errors.push('connects must list at least one module')
  for (const m of chain?.connects ?? []) if (!MODULES.includes(m)) errors.push(`connects: unknown module "${m}" (known: ${MODULES.join(', ')})`)
  if (!chain?.needs || !Array.isArray(chain.needs.personas)) errors.push('needs.personas must be a list')
  if (chain?.tags !== undefined && !(Array.isArray(chain.tags) && chain.tags.every((t) => typeof t === 'string'))) errors.push('tags must be a list of words (for example: franchise, rbac)')
  if (!Array.isArray(chain?.steps)) errors.push('steps must be a list')
  else chain.steps.forEach((s, i) => errors.push(...validateStep(s, i + 1, verbs, 'steps')))
  if (chain?.known !== undefined && !String(chain.known).trim()) errors.push('known must say why (for example: dashboard is under development)')
  if (chain?.leaves !== undefined && !String(chain.leaves).trim()) errors.push('leaves must say what remains (for example: a blocked QA- executive)')
  if (chain?.needs?.mutates && !(Array.isArray(chain.cleanup) && chain.cleanup.length)) errors.push('a chain with needs.mutates must have a cleanup')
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
  return chains
}

/** The chains that name this module in `connects`. */
export const chainsForModule = (chains, moduleName) => chains.filter((c) => c.connects.includes(moduleName))

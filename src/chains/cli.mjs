/** Argument parsing and text output for `ecocrew chains ...`. */
import { MODULES, ADMIN_MODULES, chainsForModule, journeysOf, auditsOf } from './load.mjs'
import { moduleCoverage } from '../coverage.mjs'

const USAGE = 'Usage: ecocrew chains list [--module <m>] | map | run [--module <m>] [--tag <suite>] [--id <chain>] [--yes] [--resume <runId>] | run-all [--with-phone] [--with-changes] [--yes]'

const valueOf = (argv, flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] ?? null : null)

export function parseChainsArgs(argv) {
  const action = argv[1]
  if (!['list', 'map', 'run', 'run-all'].includes(action)) throw new Error(USAGE)
  const base = { action, module: valueOf(argv, '--module'), tag: valueOf(argv, '--tag'), id: valueOf(argv, '--id'), yes: argv.includes('--yes'), resume: valueOf(argv, '--resume') }
  return action === 'run-all' ? { ...base, withPhone: argv.includes('--with-phone'), withChanges: argv.includes('--with-changes') } : base
}

/** The chains to run: by module, by id, or all. Throws a message that lists the valid names. */
export function selectChains(chains, { module = null, id = null, tag = null } = {}) {
  if (tag) {
    const hit = chains.filter((c) => c.tags?.includes(tag))
    if (!hit.length) throw new Error(`Unknown tag "${tag}". Tags: ${[...new Set(chains.flatMap((c) => c.tags ?? []))].sort().join(', ') || '(none yet)'}`)
    return hit
  }
  if (id) {
    const hit = chains.filter((c) => c.id === id)
    if (!hit.length) throw new Error(`Unknown chain "${id}". Chains: ${chains.map((c) => c.id).join(', ')}`)
    return hit
  }
  if (module) {
    if (!MODULES.includes(module)) throw new Error(`Unknown module "${module}". Modules: ${MODULES.join(', ')}`)
    // journeys only: the page-crawl audits belong to the whole site, not to one module (run them with `ecocrew audit`)
    const hit = journeysOf(chainsForModule(chains, module))
    if (!hit.length) throw new Error(`No journeys yet for module "${module}". Modules with journeys: ${MODULES.filter((m) => journeysOf(chainsForModule(chains, m)).length).join(', ')}`)
    return hit
  }
  return chains
}

const coverageLine = (c) => `Journeys cover ${c.covered} of ${c.total} Web Admin modules (${c.percent}%). Not yet: ${c.missing.join(', ') || 'none'}`

export function formatModuleMap(chains) {
  return MODULES.map((m) => {
    const ids = journeysOf(chainsForModule(chains, m)).map((c) => c.id)
    return `${m}: ${ids.length ? ids.join(', ') : '(no journeys yet)'}`
  }).concat(`audit (whole site, run by "ecocrew audit"): ${auditsOf(chains).map((c) => c.id).join(', ')}`, coverageLine(moduleCoverage(chains, ADMIN_MODULES))).join('\n')
}

export function formatChainList(chains) {
  return chains.map((c) => {
    const flags = [c.needs?.phone?.length ? `phone (${c.needs.phone.join(', ')})` : null, c.needs?.mutates ? 'changes data' : 'read-only', `as ${c.needs?.personas?.join(' + ')}`].filter(Boolean).join('; ')
    return `${c.id}: ${c.title}\n  ${c.kind}; modules: ${c.connects.join(', ')}\n  ${flags}`
  }).join('\n')
}

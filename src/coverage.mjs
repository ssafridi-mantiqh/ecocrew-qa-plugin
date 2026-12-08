import { ADMIN_MODULES } from './chains/load.mjs'

/** How many of `modules` at least one journey connects (audits only crawl pages, so they do not count). */
export function moduleCoverage(chains, modules) {
  const missing = modules.filter((m) => !chains.some((c) => c.kind === 'journey' && c.connects.includes(m)))
  const covered = modules.length - missing.length
  return { covered, total: modules.length, percent: modules.length ? Math.round((100 * covered) / modules.length) : 0, missing }
}

/** coverage.md: which chains touched which module on this run, what was skipped and why, and which modules have nothing at all. */
export function buildCoverage({ chains, results, skipped = [], modules }) {
  const resultOf = Object.fromEntries(results.map((r) => [r.chain, r.result]))
  const reason = Object.fromEntries(skipped.map((s) => [s.id, s.reason]))
  const rows = modules.map((m) => {
    const touching = chains.filter((c) => c.connects.includes(m))
    if (!touching.length) return `| ${m} | no chain covers this module |`
    return `| ${m} | ${touching.map((c) => `${c.id}: ${resultOf[c.id] ?? 'not run'}${resultOf[c.id] === 'skipped' ? ` (${reason[c.id]})` : ''}`).join('; ')} |`
  })
  const cov = moduleCoverage(chains, modules.filter((m) => ADMIN_MODULES.includes(m)))
  return ['# Coverage on this run', '', `Journeys on this run cover ${cov.covered} of ${cov.total} Web Admin modules (${cov.percent}%).`, '', 'A module with "no chain covers this module" has no automated check yet: test it by hand or add a chain.', '', '| Module | Chains and results |', '|---|---|', ...rows, ''].join('\n')
}

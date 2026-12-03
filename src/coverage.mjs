/** coverage.md: which chains touched which module on this run, what was skipped and why, and which modules have nothing at all. */
export function buildCoverage({ chains, results, skipped = [], modules }) {
  const resultOf = Object.fromEntries(results.map((r) => [r.chain, r.result]))
  const reason = Object.fromEntries(skipped.map((s) => [s.id, s.reason]))
  const rows = modules.map((m) => {
    const touching = chains.filter((c) => c.connects.includes(m))
    if (!touching.length) return `| ${m} | no chain covers this module |`
    return `| ${m} | ${touching.map((c) => `${c.id}: ${resultOf[c.id] ?? 'not run'}${resultOf[c.id] === 'skipped' ? ` (${reason[c.id]})` : ''}`).join('; ')} |`
  })
  return ['# Coverage on this run', '', 'A module with "no chain covers this module" has no automated check yet: test it by hand or add a chain.', '', '| Module | Chains and results |', '|---|---|', ...rows, ''].join('\n')
}

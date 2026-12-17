/** `ecocrew test all`: which chains a full run includes, and the one-row-per-chain summary. */

/** Read-only chains without a phone by default; --with-phone adds read-only phone chains; --with-changes adds data-changing ones. */
export function selectForRunAll(chains, { withPhone = false, withChanges = false } = {}) {
  return chains.filter((c) => {
    const needsPhone = (c.needs?.phone ?? []).length > 0
    const changes = !!c.needs?.mutates
    return (!needsPhone || withPhone) && (!changes || withChanges)
  })
}

const RANK = { fail: 3, known: 2, pass: 1 }

/** [{chain, result: 'pass'|'known'|'fail'|'not run', steps}] for the chains that were meant to run (fail > known > pass). */
export function summarizeChainResults(steps, chainIds, skipped = []) {
  return chainIds.map((id) => {
    if (skipped.some((s) => s.id === id)) return { chain: id, result: 'skipped', steps: 0 }
    const mine = steps.filter((s) => s.id.startsWith(`${id}:`))
    if (!mine.length) return { chain: id, result: 'not run', steps: 0 }
    const worst = mine.reduce((w, s) => ((RANK[s.status] ?? 0) > (RANK[w] ?? 0) ? s.status : w), 'pass')
    return { chain: id, result: worst === 'known' || worst === 'fail' ? worst : 'pass', steps: mine.length }
  })
}

/** A chain needs the personas it names; when one is not configured the chain is skipped (not failed). */
export function partitionByPersonas(chains, available) {
  const run = []
  const skipped = []
  for (const chain of chains) {
    const missing = (chain.needs?.personas ?? []).filter((p) => !available.includes(p))
    if (missing.length) skipped.push({ id: chain.id, reason: `needs ${missing.join(' and ')}, which is not configured` })
    else run.push(chain)
  }
  return { run, skipped }
}

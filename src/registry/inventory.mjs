/**
 * What the live admin shows each persona, against the known route map. Information only: roles and sidebars are edited by hand
 * during testing, so nothing here judges permissions or compares with an earlier run, and nothing here can fail a run.
 */
export function buildInventory({ sidebars, routes, groups = {}, external = [] }) {
  const known = Object.keys(routes)
  const personas = {}
  for (const [persona, labels] of Object.entries(sidebars)) {
    if (!Array.isArray(labels)) { personas[persona] = { readable: false, labels: [], groups: [], external: [], untested: [], notVisible: [] }; continue }
    personas[persona] = {
      readable: true,
      labels,
      groups: groups[persona] ?? [],
      external: labels.filter((l) => external.includes(l)),
      untested: labels.filter((l) => !known.includes(l) && !external.includes(l) && !(groups[persona] ?? []).includes(l)),
      notVisible: known.filter((l) => !labels.includes(l))
    }
  }
  return { personas }
}

export function renderInventory(inv) {
  const out = ['## What this admin shows (live)', '', 'For context only: state changes between runs are expected (roles, orders and dashboards are edited while testing). Nothing here fails a run.', '']
  for (const [persona, p] of Object.entries(inv.personas)) {
    if (!p.readable) { out.push(`- ${persona}: the sidebar could not be read`); continue }
    out.push(`- ${persona}: ${p.labels.length} sidebar entries`)
    if (p.untested.length) out.push(`  - not tested yet (not in the route map, so no generic check covers them): ${p.untested.join(', ')}`)
    if (p.external?.length) out.push(`  - external portals (open another site, not checked here): ${p.external.join(', ')}`)
    out.push(`  - mapped modules this persona cannot see: ${p.notVisible.length}`)
  }
  out.push('')
  return out.join('\n')
}

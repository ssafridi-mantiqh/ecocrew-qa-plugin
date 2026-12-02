/** Route-level access check: every sidebar module is probed by typing its URL as the sub-admin and compared with the role. */

export const routeKey = (label) => String(label).toLowerCase().replace(/[^a-z0-9]/g, '')

/** [{label, path}] for the sidebar labels that have a known static path, once each, in sidebar order. */
export function planRouteSweep(sidebar, routes) {
  const byKey = new Map(Object.entries(routes).filter(([, p]) => p).map(([name, path]) => [routeKey(name), path]))
  const seen = new Set()
  const plan = []
  for (const label of sidebar) {
    const key = routeKey(label)
    if (seen.has(key) || !byKey.has(key)) continue
    seen.add(key)
    plan.push({ label, path: byKey.get(key) })
  }
  return plan
}

/** Mismatch lines: a page that should load but is blocked, one that loads but should not, or a probe that got signed out. */
export function judgeRouteSweep(plan, results, allowedLabels) {
  const allowed = new Set(allowedLabels.map(routeKey))
  const out = []
  for (const { label, path } of plan) {
    const r = results[path]
    const should = allowed.has(routeKey(label))
    if (r === 'signed-out') out.push(`SIGNED OUT while probing: ${label} (${path})`)
    else if (r === 'timeout') out.push(`DID NOT LOAD (timeout): ${label} (${path})`)
    else if (should && r !== 'loads') out.push(`BLOCKED but allowed: ${label} (${path})`)
    else if (!should && r === 'loads') out.push(`LOADS but not allowed: ${label} (${path})`)
  }
  return out
}

/** Probes each planned path and returns the mismatches. IO is injected so the logic is testable. */
export async function rbacRouteSweep({ readUniverse, readAllowed, probe, routes, log = () => {} }) {
  const plan = planRouteSweep(await readUniverse(), routes)
  if (!plan.length) throw new Error('No sidebar module has a known route, so nothing can be probed')
  const allowed = await readAllowed()
  const allowedKeys = new Set(allowed.map(routeKey))
  const shouldLoad = plan.filter((p) => allowedKeys.has(routeKey(p.label))).length
  log(`RBAC sweep: probed ${plan.length} routes (${shouldLoad} allowed, ${plan.length - shouldLoad} should be blocked)`)
  const results = {}
  for (const { path } of plan) results[path] = await probe(path)
  return judgeRouteSweep(plan, results, allowed)
}

/** Splits paths into those whose module the role allows (kept) and the rest (skipped), using the same label matching as the sweep. */
export function filterPathsByRole(paths, routes, allowedLabels) {
  const allowed = new Set(allowedLabels.map(routeKey))
  const labelsByPath = new Map()
  for (const [name, path] of Object.entries(routes)) if (path) labelsByPath.set(path, [...(labelsByPath.get(path) ?? []), routeKey(name)])
  const kept = []
  const skipped = []
  for (const p of paths) (labelsByPath.get(p)?.some((k) => allowed.has(k)) ? kept : skipped).push(p)
  return { kept, skipped }
}

/** Helpers for chains that change data: recognisable names so leftovers can be found and removed. */

/** "QA-<last 6 of the run id>-<base>", e.g. QA-dfb651-Test role. */
export function qaName(runId, base) {
  if (!String(base ?? '').trim()) throw new Error('qaName needs a name for the record')
  return `QA-${String(runId).split('-').pop()}-${base}`
}

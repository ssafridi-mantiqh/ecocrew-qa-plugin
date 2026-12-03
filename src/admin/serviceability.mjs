/** Serviceability: the pincodes the Web Admin map says are served (Pincodes available map), checked for sane data. */

/** Problems in the served-pincode list; pincode (optional) is the QA customer's, which must be served. */
export function judgeServedPincodes(list, { pincode = null } = {}) {
  if (!Array.isArray(list) || !list.length) return ['The map lists no served pincodes']
  const problems = []
  const seen = new Set()
  for (const e of list) {
    const p = String(e?.pincode ?? '')
    if (!/^\d{6}$/.test(p)) problems.push(`Pincode "${p}" is not 6 digits`)
    if (seen.has(p)) problems.push(`Pincode ${p} is listed more than once`)
    seen.add(p)
    if (!e?.place_id) problems.push(`Pincode ${p} has no place id, so the map cannot draw it`)
  }
  if (pincode && !seen.has(String(pincode))) problems.push(`The customer's pincode ${pincode} is not in the served list, so the User App should refuse its address`)
  return [...new Set(problems)]
}

/** Opens the pincodes map as the admin, reads the list the page loads and returns its problems (empty = fine). */
export async function checkServedPincodes(session, { pincode = null } = {}) {
  const response = await session.waitForResponse('/service-pincode/map-pincodes', () => session.goto('/pincodes-available-map'))
  return judgeServedPincodes(await response.json(), { pincode })
}

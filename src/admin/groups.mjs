/** Finds which service group the QA customer belongs to, from the group the admin API stamps on each of their orders. */

const PAGE = '/pickup-schedule/list-pickup-schedule/Ongoing'
const STATUSES = ['Ongoing', 'Completed', 'Cancelled']

/** The group name on the customer's most recent order that has one, across the given /order response bodies. Null if none. */
export function groupFromOrders(bodies, mobile) {
  if (!mobile) return null
  const mine = []
  for (const body of bodies) {
    if (!Array.isArray(body?.order)) continue
    for (const o of body.order) if (String(o?.userId?.mobile) === String(mobile) && o?.areaGroup?.name) mine.push(o)
  }
  mine.sort((a, b) => String(b.created ?? b.createdOn ?? '').localeCompare(String(a.created ?? a.createdOn ?? '')))
  return mine[0]?.areaGroup.name ?? null
}

/** Asks the order API for the customer's orders in each list (by mobile search, so it is not limited to the first page) and returns their group. Null when there is none. */
export async function readCustomerGroup(session, mobile, { statuses = STATUSES } = {}) {
  if (!mobile) return null
  // load one list as the admin so the call below can reuse the page's own address and sign-in
  const first = await session.waitForResponse('/order?', () => session.goto(PAGE))
  const url = new URL(first.url())
  const headers = { authorization: (await first.request().allHeaders()).authorization }
  const bodies = []
  for (const status of statuses) {
    const u = new URL(url)
    u.searchParams.set('status', status)
    u.searchParams.set('search', mobile)
    u.searchParams.set('page', '1')
    try {
      const res = await session.context.request.get(u.toString(), { headers })
      if (res.ok()) bodies.push(await res.json())
    } catch {
      // a list that does not answer is not evidence; the next one may still show the group
    }
    const found = groupFromOrders(bodies, mobile)
    if (found) return found
  }
  return null
}

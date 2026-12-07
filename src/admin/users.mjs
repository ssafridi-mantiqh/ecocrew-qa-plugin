/** Users > User list and View user details, checked against the API responses the pages load themselves. Read-only. */
import { NotApplicable } from '../not-applicable.mjs'
import { capturePageApi, readTableRows } from './pageapi.mjs'

const num = (s) => Number(String(s).replace(/[₹,\s]/g, ''))
const clean = (v) => String(v ?? '').trim()
const shown = (v) => clean(v) || '--' // the tables print a blank name or email as --
const idOf = (u) => String(u.id).slice(0, 8) // ids, not names or mobiles, in findings

/** Card label -> /user/kpi field. Each label is matched whole (" | " after it), so "requests" never reads "requests cancelled". */
const KPI_CARDS = {
  'No. of active users': 'activeUser',
  'No. of pickups requests': 'pickupOrders',
  'No. of pickups requests cancelled': 'pickupOrdersCanceled',
  'No. of ecostore orders': 'ecoStoreOrder',
  'No. of ecostore orders cancelled': 'ecoStoreOrderCanceled'
}

/** The five KPI cards from the page text (" | "-joined lines, value before label). Missing cards are left out. */
export function parseUserKpis(text) {
  const out = {}
  for (const [label, key] of Object.entries(KPI_CARDS)) {
    const m = new RegExp(`([\\d,]+) \\| ${label.replace(/\./g, '\\.')} \\|`).exec(`${text} |`)
    if (m) out[key] = num(m[1])
  }
  return out
}

/** Cards against /user/kpi; active users cannot exceed the list's user count. */
export function judgeUserKpis(api, cards, totalUsers) {
  const problems = []
  for (const [label, key] of Object.entries(KPI_CARDS)) {
    if (cards[key] === undefined) problems.push(`Users card "${label}" is missing`)
    else if (cards[key] !== api[key]) problems.push(`Users card "${label}" shows ${cards[key]} but /user/kpi says ${api[key]}`)
  }
  if (Number.isFinite(totalUsers) && api.activeUser > totalUsers) problems.push(`Users: ${api.activeUser} active users is more than the ${totalUsers} users in the list`)
  return problems
}

/** Table rows ([Sl, Username, Mobile, Email, Status, Actions]) against the API page they came from. */
export function judgeUserRows(apiRows, uiRows) {
  const problems = uiRows.length === apiRows.length ? [] : [`The Users table shows ${uiRows.length} rows but the API page has ${apiRows.length}`]
  const byMobile = new Map(uiRows.map((r) => [r[2], r]))
  for (const u of apiRows) {
    const row = byMobile.get(clean(u.mobile))
    if (!row) { problems.push(`User ${idOf(u)} is in the API page but not in the table`); continue }
    if (row[1] !== shown(u.name)) problems.push(`User ${idOf(u)}: the table shows name "${row[1]}" but the API has "${shown(u.name)}"`)
    if (row[3] !== shown(u.email)) problems.push(`User ${idOf(u)}: the table shows email "${row[3]}" but the API has "${shown(u.email)}"`)
    const blocked = row[4] === 'Blocked'
    if (blocked && !u.isBlocked) problems.push(`User ${idOf(u)}: the table shows Blocked but the API says active`)
    if (!blocked && u.isBlocked) problems.push(`User ${idOf(u)}: the table shows ${row[4]} but the API says blocked`)
  }
  return problems
}

/** The Pickups table's "Pickup value": web-admin cmpUser/utils.ts pickupFinalAmount (not order_amount_received). */
export function pickupValue(o) {
  const n = (k) => Number(o?.[k] || 0)
  const before = n('order_executive_amount') - n('pickup_charge') - n('tip_amount') + n('order_cashback') + n('order_earlier_ecocash')
  const final = before - (n('payout_charge_percentage') > 0 ? Math.ceil((before * n('payout_charge_percentage')) / 100) : 0)
  return final > 0 && final < 5 ? 0 : final
}

/** One user's detail page: /user/:id and the profile agree with the list row; the Pickups table shows /user/pickUp/:id (first page). */
export function judgeUserDetail(listUser, detailApi, page, pickups) {
  const who = `User ${idOf(listUser)}`
  const problems = []
  const d = Array.isArray(detailApi) ? detailApi[0] : detailApi
  if (!d) return [`${who}: /user/:id returned nothing`]
  if (clean(d.mobile) !== clean(listUser.mobile)) problems.push(`${who}: /user/:id has mobile ending ${clean(d.mobile).slice(-4)} but the list has ${clean(listUser.mobile).slice(-4)}`)
  if (clean(page.name) !== clean(listUser.name)) problems.push(`${who}: the profile shows name "${clean(page.name)}" but the list has "${clean(listUser.name)}"`)
  if (clean(page.mobile) !== clean(listUser.mobile)) problems.push(`${who}: the profile shows mobile ending ${clean(page.mobile).slice(-4)} but the list has ${clean(listUser.mobile).slice(-4)}`)
  const apiRows = pickups.result ?? []
  if (page.pickupRows.length !== apiRows.length) problems.push(`${who}: the Pickups table shows ${page.pickupRows.length} rows but /user/pickUp says ${apiRows.length}`)
  else apiRows.forEach((o, i) => {
    const v = num(page.pickupRows[i][3])
    if (v !== pickupValue(o)) problems.push(`${who}: pickup row ${i + 1} shows value ${v} but the API's figures give ${pickupValue(o)}`)
  })
  return problems
}

const MAIN_TEXT = () => (document.querySelector('main') || document.body).innerText.replace(/\n+/g, ' | ')

/** Users list (cards, first page) and the first `details` users' detail pages, each against the API the page loaded. */
export async function checkUsers(s, { details = 2 } = {}) {
  const api = await capturePageApi(s, { kpi: (u) => u.includes('/user/kpi'), list: (u) => /\/user\?/.test(u) }, () => s.goto('/users/list-users'))
  const users = api.list.body.result ?? []
  if (!users.length) throw new NotApplicable('The Users list is empty on this environment')
  const uiRows = await readTableRows(s, { minCells: 6 })
  const problems = [...judgeUserKpis(api.kpi.body, parseUserKpis(await s.page.evaluate(MAIN_TEXT)), api.list.body.totalCount), ...judgeUserRows(users, uiRows)]
  for (const u of users.slice(0, details)) {
    const d = await capturePageApi(s, { user: (x) => x.includes(`/user/${u.id}`) && !x.includes('pickUp'), pickups: (x) => x.includes(`/user/pickUp/${u.id}`) }, () => s.goto(`/users/view-user-details/${u.id}`))
    await s.page.waitForTimeout(1500)
    const text = await s.page.evaluate(MAIN_TEXT)
    const name = /Name :-\s*([^|]*)\|/.exec(text)?.[1] ?? ''
    const mobile = /Mobile number :-\s*([^|]*)\|/.exec(text)?.[1] ?? ''
    const pickupRows = (d.pickups.body.result ?? []).length ? await readTableRows(s, { minCells: 8 }) : []
    problems.push(...judgeUserDetail(u, d.user.body, { name, mobile, pickupRows }, d.pickups.body))
  }
  return problems
}

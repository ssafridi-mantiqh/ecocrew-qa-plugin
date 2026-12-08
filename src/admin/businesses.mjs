/** Businesses > Active / Pending / Rejected and the business profile, checked against the API the pages load. Read-only. */
import { NotApplicable } from '../not-applicable.mjs'
import { capturePageApi, readTableRows } from './pageapi.mjs'

/**
 * Each tab and the status it asks /business/user for (web-admin cmpB2B: Block moves a business to failed, Unblock to approved).
 * `also`: other statuses the tab may hold. The API returns "reviewed" rows on Active, and web-admin shows them as Active
 * (cmpB2B/components/pending/InfoMarker.tsx treats approved and reviewed alike), so they are not misfiled.
 */
export const BUSINESS_TABS = [
  { path: 'list-active', label: 'Active businesses', status: 'approved', also: ['reviewed'] },
  { path: 'list-pending', label: 'Pending businesses', status: 'pending' },
  { path: 'list-rejected', label: 'Rejected businesses', status: 'failed' }
]

const clean = (v) => String(v ?? '').trim()
const dash = (v) => clean(v) || '-'
const idOf = (x) => String(x.id).slice(0, 8)

/** All rows of every tab (from the API): only the tab's status, not deleted, each business in one tab. */
export function judgeBusinessTabs(tabs) {
  const problems = []
  const seen = new Map()
  for (const t of tabs) {
    for (const r of t.rows) {
      if (r.status !== t.status && !t.also?.includes(r.status)) problems.push(`Business ${idOf(r)} is on ${t.label} with status "${r.status}" (the tab asks for ${t.status})`)
      if (r.isDeleted) problems.push(`Business ${idOf(r)} is deleted but listed on ${t.label}`)
    }
  }
  for (const t of tabs) {
    for (const r of t.rows) {
      if (seen.has(r.id) && seen.get(r.id) !== t.label) problems.push(`Business ${idOf(r)} is on both ${seen.get(r.id)} and ${t.label}`)
      else seen.set(r.id, t.label)
    }
  }
  return problems
}

/** Table rows ([Sl, Business Name, Username, Mobile, Email, Referrer Code, Status, Actions]) against the API page (web-admin BusinessTable.tsx). */
export function judgeBusinessTable(label, apiRows, uiRows) {
  const problems = uiRows.length === apiRows.length ? [] : [`${label} shows ${uiRows.length} rows but the API page has ${apiRows.length}`]
  const byKey = new Map(uiRows.map((r) => [`${r[1]}|${r[3]}`, r]))
  for (const a of apiRows) {
    const row = byKey.get(`${dash(a.name)}|${dash(a.user?.mobile)}`)
    if (!row) { problems.push(`Business ${idOf(a)} is in the ${label} API page but not in the table`); continue }
    for (const [i, field, want] of [[2, 'username', dash(a.user?.name)], [4, 'email', dash(a.user?.email)], [5, 'referrer code', dash(a.referrerCode)]]) {
      if (row[i] !== want) problems.push(`Business ${idOf(a)} on ${label}: the table shows ${field} "${row[i]}" but the API has "${want}"`)
    }
  }
  return problems
}

/** The profile of a listed business: /business/user/:id is the same business, same status and owner mobile; the page names it. */
export function judgeBusinessProfile(listed, detail, pageText) {
  const d = detail?.result
  const who = `Business ${idOf(listed)}`
  if (!d) return [`${who}: /business/user/:id returned nothing`]
  const problems = []
  if (d.status !== listed.status) problems.push(`${who}: /business/user/:id says status "${d.status}" but it is listed as ${listed.status}`)
  const mobile = clean(d.userId?.mobile)
  if (mobile !== clean(listed.user?.mobile)) problems.push(`${who}: /business/user/:id has mobile ending ${mobile.slice(-4)} but the list has ${clean(listed.user?.mobile).slice(-4)}`)
  if (!pageText.includes(clean(listed.name))) problems.push(`${who}: the profile page does not show the business name`)
  return problems
}

/** Reads the three tabs (screen and API, all rows of the configured city) and the first active business's profile. */
export async function checkBusinesses(s, { city } = {}) {
  const tabs = []
  const problems = []
  // pick the city first: the selection sticks across pages, so each tab's captured request is already for that city
  if (city) { await s.goto('/businesses/list-active'); await s.ensureCity(city) }
  for (const t of BUSINESS_TABS) {
    const { list } = await capturePageApi(s, { list: (u) => u.includes(`/business/user?status=${t.status}`) }, () => s.goto(`/businesses/${t.path}`))
    const rows = (await list.refetch({ params: { page: 1, limit: 1000 } })).result ?? []
    tabs.push({ ...t, rows })
    if ((list.body.result ?? []).length) problems.push(...judgeBusinessTable(t.label, list.body.result, await readTableRows(s, { minCells: 8 })))
  }
  problems.unshift(...judgeBusinessTabs(tabs))
  const first = tabs[0].rows[0]
  if (!first && tabs.every((t) => !t.rows.length)) throw new NotApplicable(`No businesses in ${city || 'the selected city'}`)
  if (first) {
    const { detail } = await capturePageApi(s, { detail: (u) => u.includes(`/business/user/${first.id}`) }, () => s.goto(`/businesses/business-profile/${first.id}`))
    await s.page.waitForTimeout(1500)
    problems.push(...judgeBusinessProfile(first, detail.body, await s.page.evaluate(() => document.body.innerText)))
  }
  return problems
}

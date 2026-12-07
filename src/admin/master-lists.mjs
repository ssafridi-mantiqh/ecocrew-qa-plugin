/** Master directory lists without a module of their own in src/admin: Drives, Festive offers. Each against the API its page loads. Read-only. */
import { NotApplicable } from '../not-applicable.mjs'
import { capturePageApi, readTableRows } from './pageapi.mjs'

const clean = (v) => String(v ?? '').trim()

// ---- Drives (/drives?city=..., one city at a time) ----

/** A city's drives: named, start on or before end, in a group that exists and is not deleted, not deleted themselves. */
export function judgeDrives(city, drives) {
  const problems = []
  for (const d of drives) {
    const who = clean(d.name) ? `Drive "${clean(d.name)}" (${city})` : `Drive ${d.id} (${city})`
    if (d.startDate && d.endDate && d.endDate < d.startDate) problems.push(`${who} ends ${d.endDate} before it starts ${d.startDate}`)
    if (!clean(d.name)) problems.push(`${who} has no name`)
    if (!d.area) problems.push(`${who} has no group`)
    if (d.deleted) problems.push(`${who} is deleted but listed`)
    if (d.area?.deleted) problems.push(`${who} belongs to group "${d.area.name}", which is deleted`)
  }
  return problems
}

/** Drives table rows ([Drive Name, Group, Start, End, Status, Actions]) against the API page. */
export function judgeDriveTable(apiDrives, uiRows) {
  const problems = uiRows.length === apiDrives.length ? [] : [`The Drives table shows ${uiRows.length} rows but the API page has ${apiDrives.length}`]
  const byName = new Map(uiRows.map((r) => [r[0], r]))
  for (const d of apiDrives) {
    const row = byName.get(clean(d.name))
    if (!row) problems.push(`Drive "${clean(d.name)}" is in the API page but not in the table`)
    else if (row[1] !== clean(d.area?.name)) problems.push(`Drive "${clean(d.name)}": the table shows group "${row[1]}" but the API has "${clean(d.area?.name)}"`)
  }
  return problems
}

/** Every city's drives (from the cities the admin may see), then the table and one drive's page in the first city that has drives. */
export async function checkDrives(s, { city } = {}) {
  const api = await capturePageApi(s, { drives: (u) => u.includes('/drives?'), me: (u) => u.includes('/admin-auth?') }, () => s.goto('/master-directory/drives'))
  const cities = api.me.body.cities ?? []
  const problems = []
  const withDrives = []
  for (const c of cities) {
    const drives = (await api.drives.refetch({ params: { city: c.id, page: 1, limit: 1000 } })).drives ?? []
    problems.push(...judgeDrives(c.city, drives))
    if (drives.length) withDrives.push(c)
  }
  if (!withDrives.length) throw new NotApplicable('No city has a drive on this environment')
  const pick = withDrives.find((c) => c.city === city) ?? withDrives[0]
  const { drives: page } = await capturePageApi(s, { drives: (u) => u.includes('/drives?') && u.includes(pick.id) }, () => s.ensureCity(pick.city))
  const shown = page.body.drives ?? []
  problems.push(...judgeDriveTable(shown, shown.length ? await readTableRows(s, { minCells: 5 }) : []))
  if (shown[0]) {
    await s.goto(`/master-directory/drives/${shown[0].id}`)
    await s.page.waitForTimeout(4000)
    if (!(await s.page.evaluate(() => document.body.innerText)).includes(clean(shown[0].name))) problems.push(`The page of drive "${clean(shown[0].name)}" does not show its name`)
  }
  return problems
}

// ---- Festive offers (/offers) ----

/** An API time as the Festive offers table prints it: DD-MM-YYYY, hh:mm AM in India time. */
export function istDateTime(iso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return `${p.day}-${p.month}-${p.year}, ${p.hour}:${p.minute} ${p.dayPeriod.toUpperCase()}`
}

const day = (iso) => new Date(iso).toISOString().slice(0, 10)

/**
 * Every offer's status must fit its dates (running not after its end, expired not before it). Active offers (the User App shows them):
 * start before end, order value and cashback above 0, cashback not above the order value, no two overlapping with the same priority.
 */
export function judgeOffers(offers, now = new Date()) {
  const problems = []
  for (const o of offers) {
    const ended = new Date(o.of_to) < now
    if (o.of_status === 'running' && ended) problems.push(`Offer "${o.of_title}" ended ${day(o.of_to)} but its status is still "running"`)
    if (o.of_status === 'expired' && !ended) problems.push(`Offer "${o.of_title}" is "expired" but runs until ${day(o.of_to)}`)
  }
  const active = offers.filter((o) => o.of_active)
  for (const o of active) {
    if (!(new Date(o.of_from) < new Date(o.of_to))) problems.push(`Active offer "${o.of_title}" ends before it starts`)
    if (!(o.of_order_value > 0) || !(o.of_offer_cashback > 0)) problems.push(`Active offer "${o.of_title}" has an order value or cashback of 0 or less`)
    else if (o.of_offer_cashback > o.of_order_value) problems.push(`Active offer "${o.of_title}" gives ₹${o.of_offer_cashback} cashback on a ₹${o.of_order_value} order (more than the order)`)
  }
  active.forEach((a, i) => active.slice(i + 1).forEach((b) => {
    if (a.of_priority === b.of_priority && new Date(a.of_from) < new Date(b.of_to) && new Date(b.of_from) < new Date(a.of_to)) problems.push(`Active offers "${a.of_title}" and "${b.of_title}" overlap in dates with the same priority ${a.of_priority}`)
  }))
  return problems
}

/** Festive offers table rows ([Sl, Title, From, To, Order value, Cashback, Status, Actions]) against the API page, in order. */
export function judgeOfferTable(apiOffers, uiRows) {
  const problems = uiRows.length === apiOffers.length ? [] : [`The Festive offers table shows ${uiRows.length} rows but the API page has ${apiOffers.length}`]
  apiOffers.forEach((o, i) => {
    const row = uiRows[i]
    if (!row) return
    const who = `Offer "${o.of_title}"`
    for (const [col, what, want] of [[1, 'title', clean(o.of_title)], [2, 'from date', istDateTime(o.of_from)], [3, 'to date', istDateTime(o.of_to)], [4, 'order value', `₹${o.of_order_value}`], [5, 'cashback', `₹${o.of_offer_cashback}`]]) {
      if (row[col] !== want) problems.push(`${who}: the table shows ${what} "${row[col]}" but the API has "${want}"`)
    }
    if ((row[6] === 'ON') !== Boolean(o.of_active)) problems.push(`${who}: the table shows ${row[6]} but the API says ${o.of_active ? 'active' : 'inactive'}`)
  })
  return problems
}

/** Every festive offer (one large page) judged, and the first page against the table. */
export async function checkFestiveOffers(s) {
  const { offers } = await capturePageApi(s, { offers: (u) => u.includes('/offers?') }, () => s.goto('/master-directory/festive-offers'))
  const all = (await offers.refetch({ params: { page: 1, limit: 1000 } })).data ?? []
  if (!all.length) throw new NotApplicable('There are no festive offers on this environment')
  const page = offers.body.data ?? []
  return [...judgeOffers(all), ...judgeOfferTable(page, (await readTableRows(s, { minCells: 8 })).filter((r) => r[1]))]
}

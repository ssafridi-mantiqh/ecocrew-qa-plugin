/**
 * Live choices for record inputs: what the admin lists now, read from the API answer its own page loads (GET only, the page's own
 * sign-in; nothing is changed). Parsers are pure so they are tested with saved answers; the readers open one page each.
 * Each choice is { value, label }: `value` is what the chain receives, `label` is what a tester reads (mobiles masked).
 */
import { capturePageApi } from '../admin/pageapi.mjs'
import { ORDER_STATUSES, displayValue } from './kinds.mjs'

const clean = (v) => String(v ?? '').trim()
const byLabel = (a, b) => a.label.localeCompare(b.label)

function unique(choices) {
  const seen = new Set()
  return choices.filter((c) => c.value !== '' && !seen.has(String(c.value).toLowerCase()) && seen.add(String(c.value).toLowerCase()))
}

/** Master directory > City (/city?): { data: [{ city, state }] }. */
export function cityChoices(body) {
  return unique((body?.data ?? []).map((c) => ({ value: clean(c?.city), label: clean(c?.state) ? `${clean(c.city)} (${clean(c.state)})` : clean(c?.city) }))).sort(byLabel)
}

/** Admin users > Roles (/admin-roles): { data: [{ a_role }] }. */
export function roleChoices(body) {
  return unique((body?.data ?? []).map((r) => ({ value: clean(r?.a_role), label: clean(r?.a_role) }))).sort(byLabel)
}

/** Pickup executives (/delivery-executive?): { result: [{ name, phone, status }] }; active ones only, mobile shown by its last 4 digits. */
export function executiveChoices(body) {
  return unique((body?.result ?? []).filter((e) => e?.status !== false).map((e) => ({ value: clean(e?.phone), label: `${clean(e?.name) || 'No name'} (mobile ${displayValue('executive', clean(e?.phone))})` }))).sort(byLabel)
}

/**
 * B2C pickup orders (/order?status=...): { order: [{ id, status, areaGroup: { name }, timeslot_id: { label }, scheduleDate }] }, newest
 * first. The customer's name and mobile are left out of the label on purpose.
 */
export function orderChoices(bodies, { status = null } = {}) {
  const out = []
  for (const body of bodies) {
    for (const o of body?.order ?? []) {
      if (status && clean(o?.status).toLowerCase() !== status.toLowerCase()) continue
      const bits = [clean(o?.status), clean(o?.areaGroup?.name), clean(o?.timeslot_id?.label), clean(o?.scheduleDate ?? o?.pickupDate).slice(0, 10)].filter(Boolean)
      out.push({ value: clean(o?.id), label: `${clean(o?.id)}${bits.length ? ` (${bits.join(', ')})` : ''}`, created: clean(o?.created ?? o?.createdOn) })
    }
  }
  out.sort((a, b) => b.created.localeCompare(a.created))
  return unique(out).map(({ value, label }) => ({ value, label }))
}

/**
 * Service groups seen on the city's orders (/order? stamps areaGroup on each order). The repo knows no API that lists groups, so a
 * group with no order yet is not offered: the tester can still type it (group is not a strict kind).
 */
export function groupChoices(bodies) {
  const names = []
  for (const body of bodies) for (const o of body?.order ?? []) if (clean(o?.areaGroup?.name)) names.push(clean(o.areaGroup.name))
  return unique(names.map((n) => ({ value: n, label: n }))).sort(byLabel)
}

/** Drops the value another input of this run already holds (`filter: { not: <id> }`). */
export function applyNotFilter(choices, input, answers) {
  const not = input?.filter?.not
  if (!not || answers?.[not] === undefined) return choices
  const taken = String(answers[not]).toLowerCase()
  return choices.filter((c) => String(c.value).toLowerCase() !== taken)
}

// ---- readers: one admin page each, its own API answer re-asked as one large page ----

const BIG = { page: 1, limit: 1000 }

async function ordersOf(s, city, statuses) {
  if (city) { await s.goto('/pickup-schedule/list-pickup-schedule/Ongoing'); await s.ensureCity(city) }
  const bodies = []
  for (const status of statuses) {
    const { list } = await capturePageApi(s, { list: (u) => u.includes('/order?') && u.includes(`status=${status}`) }, () => s.goto(`/pickup-schedule/list-pickup-schedule/${status}`))
    // the list asks one slot at a time: ask each slot the page offers, one large page each
    const slots = (list.body?.totalOrder ?? []).map((b) => b.id)
    if (!slots.length) bodies.push(list.body)
    for (const slotId of slots) bodies.push(await list.refetch({ params: { ...BIG, slotId } }))
  }
  return bodies
}

export const LIVE_READERS = Object.freeze({
  async city(s) {
    const { list } = await capturePageApi(s, { list: (u) => /\/city\?/.test(u) }, () => s.goto('/master-directory/city'))
    return cityChoices(await list.refetch({ params: BIG }))
  },
  async role(s) {
    await s.goto('/admin-users')
    const { admins } = await capturePageApi(s, { admins: (u) => u.includes('/admin-auth/admins?') }, () => s.page.getByText('Admins', { exact: true }).first().click())
    return roleChoices(await admins.refetch({ replace: ['admin-auth/admins', 'admin-roles'], params: BIG }))
  },
  async executive(s, { city } = {}) {
    const path = '/master-directory/pickup-executives/list-pickup-executives'
    if (city) { await s.goto(path); await s.ensureCity(city) }
    const { list } = await capturePageApi(s, { list: (u) => u.includes('/delivery-executive?') }, () => s.goto(path))
    return executiveChoices(await list.refetch({ params: BIG }))
  },
  async order(s, { city, status } = {}) {
    return orderChoices(await ordersOf(s, city, status ? [status] : ORDER_STATUSES), { status })
  },
  async group(s, { city } = {}) {
    return groupChoices(await ordersOf(s, city, ORDER_STATUSES))
  }
})

/** The reader key for an input (its kind's `live`), plus what scopes it: the run's city, an order status filter. */
export function choiceKey(input, kinds) {
  const live = kinds[input.kind]?.live
  if (!live) return null
  return input.filter?.status ? `${live}:${input.filter.status}` : live
}

/**
 * Reads the live choices for these inputs, each source once. A reader that fails leaves that input with no choices (the tester types
 * the value) and its error in `failed`, so one slow page never stops the intake.
 */
export async function readLiveChoices(session, inputs, kinds, { city = null } = {}) {
  const choices = {}
  const failed = {}
  const cache = new Map()
  for (const input of inputs) {
    const key = choiceKey(input, kinds)
    if (!key) continue
    if (!cache.has(key)) {
      const [live, status] = key.split(':')
      cache.set(key, LIVE_READERS[live](session, { city, status }).then((list) => ({ list }), (err) => ({ error: String(err?.message ?? err).split('\n')[0] })))
    }
    const got = await cache.get(key)
    if (got.error) failed[input.id] = got.error
    else choices[input.id] = got.list
  }
  return { choices, failed }
}

/**
 * The B2B order flow in the Web Admin: approving a registered business, finding a business customer's orders in the B2B lists,
 * assigning the executive on the B2B details page, and cancelling a leftover order. Orders are read from the API response the list page
 * itself asked for (see b2b.mjs), so status, amount and payment mode are what the admin really holds.
 */
import { openList, fetchAll, B2B_STATUSES } from './b2b.mjs'
import { CANCEL_REASON } from './ordercancel.mjs'
import { pollUntil } from '../wait.mjs'

export const B2B_DETAIL = (orderId, slotId) => `/business-pickup-schedule/business-order-details/${orderId}/${slotId}`

const mobileOf = (o) => String(o?.userBusinessDetails?.userDetails?.mobile ?? '')

/** Where an order is in its life, from the fields the admin API returns: placed, assigned, closed, un_loaded or cancelled. */
export function stageOf(order) {
  if (['cancelled', 'un_loaded', 'closed'].includes(order.status)) return order.status
  return order.executiveId || order.executiveDetails?.id ? 'assigned' : 'placed'
}

/** What the steps need from an order: ids, stage, money, payment mode, executive. */
export function summariseB2bOrder(o) {
  return {
    id: o.id,
    slotId: o.timeSlotId,
    slot: String(o.timeSlotDetails?.label ?? '').replace(/\s*slot$/i, ''),
    stage: stageOf(o),
    business: String(o.userBusinessDetails?.name ?? ''),
    pickupDate: o.pickupDate,
    amountReceived: Number(o.amountReceived ?? 0),
    pickupCharge: Number(o.pickupCharge ?? 0),
    paymentMode: String(o.paymentMode?.name ?? ''),
    executive: String(o.executiveDetails?.name ?? '')
  }
}

/** The customer's B2B orders (all three lists, whole city), newest first, as summaries. `business` narrows to one business name (any case). */
export async function findB2bOrders(session, { mobile, city, business = null }, { retries = 1 } = {}) {
  const found = []
  for (const status of B2B_STATUSES) {
    const ref = await openList(session, status, city)
    const { orders } = await fetchAll(session, ref, status)
    for (const o of orders) {
      if (mobileOf(o) !== String(mobile)) continue
      if (business && String(o.userBusinessDetails?.name ?? '').toLowerCase() !== business.toLowerCase()) continue
      found.push(o)
    }
  }
  // the lists are sometimes read before the header city has taken effect and come back empty: look once more before saying "none"
  if (!found.length && retries > 0) return findB2bOrders(session, { mobile, city, business }, { retries: retries - 1 })
  return found.sort((a, b) => String(b.createdOn).localeCompare(String(a.createdOn))).map(summariseB2bOrder)
}

/** The customer's B2B orders that still block a new one: placed or assigned. A closed order waits for the warehouse unload (not part of this flow) and does not block. */
export const openB2bOrders = (orders) => orders.filter((o) => o.stage === 'placed' || o.stage === 'assigned')

/** Waits until the customer's newest B2B order reaches `stage` in this session; names what it saw otherwise. */
export async function waitForB2bStage(session, { mobile, city, business = null }, stage, { timeoutMs = 90000, intervalMs = 3000 } = {}) {
  let last = null
  try {
    return await pollUntil(async () => {
      const orders = await findB2bOrders(session, { mobile, city, business })
      last = orders[0] ? orders[0].stage : null
      return last === stage ? orders[0] : null
    }, { timeoutMs, intervalMs, what: `B2B order stage "${stage}"` })
  } catch (err) {
    if (!/^Timed out/.test(err.message)) throw err
    throw new Error(`${session.persona} sees ${last ? `"${last}"` : 'no B2B order'} but "${stage}" was expected`)
  }
}

/**
 * Opens a B2B order's details page the way a person does: from the Ongoing list, with the city selected, pressing View on the customer's row.
 * Opening the page by its address is avoided: the app forgets the header city on a fresh load and shows an empty page.
 */
export async function openB2bDetail(session, { city, mobile, orderId, slot, business }) {
  await openList(session, 'Ongoing', city)
  const page = session.page
  await page.waitForTimeout(2500)
  // the list opens on one time slot; the order's own slot has to be selected to see its row
  if (slot) {
    await page.getByText(new RegExp(`${slot}( Slot)?$`, 'i')).first().click()
    await page.waitForTimeout(2500)
  }
  const rows = page.locator('main tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)').filter({ hasText: String(mobile) }).filter({ hasText: new RegExp((business ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') })
  if (!(await rows.count())) throw new Error(`The Ongoing B2B list in ${city} has no row for ${mobile}${business ? ` (${business})` : ''} in the ${slot ?? 'selected'} slot, so order ${orderId} cannot be opened`)
  await rows.first().locator('td').last().getByText('View').click()
  await page.waitForURL(/business-order-details/, { timeout: 30000 })
  if (orderId && !page.url().includes(orderId)) throw new Error(`Opened ${page.url()} but order ${orderId} was expected: the customer has more than one open order`)
  await page.waitForTimeout(3000)
}

/**
 * Assigns the executive on the B2B details page: the last dropdown on the page (under "Assign pickup executive", empty until chosen),
 * then Assign. Done when the "Assigned pickup executive no." box shows a number. The next step's stage check is the real verification.
 */
export async function assignB2bExecutive(session, { orderId, name, city, mobile, slot, business }) {
  await openB2bDetail(session, { city, mobile, orderId, slot, business })
  const page = session.page
  await page.locator('.ant-select').last().click({ timeout: 30000 })
  // CSS lookup on purpose: role lookups report the open dropdown's options as not visible
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').filter({ hasText: name }).first().click({ timeout: 15000 })
  await page.locator('button').filter({ hasText: /^Assign$/ }).first().click({ timeout: 10000 })
  await pollUntil(
    async () => {
      if (/list-pickup-schedule/.test(page.url())) return true
      const shown = await page.locator('input').evaluateAll((els) => els.some((e) => /^\d{10}$/.test(e.value) && e.closest('div')?.parentElement?.innerText.includes('Assigned pickup executive no')))
      return shown ? true : null
    },
    { timeoutMs: 30000, intervalMs: 1000, what: 'the executive to be assigned' }
  )
}

/** Opens a B2B order's details page and cancels it with a QA reason; throws when the dialog is missing. */
export async function cancelB2bOrder(session, { id, city, mobile, slot, business }) {
  await openB2bDetail(session, { city, mobile, orderId: id, slot, business })
  const page = session.page
  await page.getByRole('button', { name: 'CANCEL PICKUP' }).click()
  const dialog = page.locator('.ant-modal, [role="dialog"]').first()
  try {
    await dialog.getByText(CANCEL_REASON).waitFor({ timeout: 15000 })
  } catch {
    throw new Error(`The cancel dialog did not open for B2B order ${id}, so it was not cancelled: cancel it by hand in the admin panel`)
  }
  await dialog.getByText(CANCEL_REASON).click()
  await dialog.locator('textarea').fill('QA test order, cancelled by ecocrew-qa')
  await dialog.getByRole('button', { name: 'Cancel pickup' }).click()
  await page.waitForURL(/list-pickup-schedule/, { timeout: 20000 })
}

/** Cancels the customer's open B2B orders (or, with keep, only reports them). */
export async function cancelCustomerB2bOrders(session, { mobile, city }, { keep = false, find = findB2bOrders, cancel = cancelB2bOrder } = {}) {
  const open = openB2bOrders(await find(session, { mobile, city }))
  if (keep) return { cancelled: 0, ids: [], kept: open.map((o) => o.id) }
  for (const o of open) await cancel(session, { ...o, city, mobile })
  return { cancelled: open.length, ids: open.map((o) => o.id) }
}

// ---- Businesses (Web Admin > Businesses > Pending / Active) ----

/** Business rows on a Businesses list (Pending or Active) as the text of each row. */
async function businessRows(page) {
  await page.waitForTimeout(2500)
  return page.locator('main tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)').evaluateAll((rs) => rs.map((r) => r.innerText.replace(/\s+/g, ' ').trim()))
}

/** True when a business of this name is on the Active list of the city (any case). */
export async function businessIsActive(session, { name, city }) {
  await session.goto('/businesses/list-active')
  if (city) await session.ensureCity(city)
  const rows = await businessRows(session.page)
  return rows.some((r) => r.toLowerCase().includes(name.toLowerCase()))
}

/** True when a business of this name waits on the Pending list of the city. */
export async function businessIsPending(session, { name, city }) {
  await session.goto('/businesses/list-pending')
  if (city) await session.ensureCity(city)
  const rows = await businessRows(session.page)
  return rows.some((r) => r.toLowerCase().includes(name.toLowerCase()))
}

/** Approves a pending business: View Details, Active, tick both verifications, Yes. Then waits for it on the Active list. */
export async function approveBusiness(session, { name, city }) {
  await session.goto('/businesses/list-pending')
  if (city) await session.ensureCity(city)
  const page = session.page
  await page.waitForTimeout(2500)
  const row = page.locator('main tbody tr').filter({ hasText: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).first()
  if (!(await row.count())) throw new Error(`No pending business named "${name}" in ${city ?? 'this city'}`)
  await row.getByText('View Details').click()
  await page.getByRole('button', { name: /^Active$/ }).click({ timeout: 30000 })
  for (const label of ['Verify business', 'Verify address']) await page.getByText(label, { exact: false }).first().click()
  await page.getByRole('button', { name: /^Yes$/ }).click()
  await pollUntil(() => businessIsActive(session, { name, city }).then((ok) => (ok ? true : null)), { timeoutMs: 45000, intervalMs: 2000, what: `"${name}" on the Active list` })
}

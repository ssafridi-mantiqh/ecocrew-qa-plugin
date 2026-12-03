/** Cleans up after a chain that placed an order: cancels the QA customer's open orders through the admin "CANCEL PICKUP" dialog. */
import { searchCustomerOrders } from './groups.mjs'

export const CANCEL_REASON = 'USER WANTS TO CANCEL THE ORDER'
const NOTE = 'QA test order, cancelled by ecocrew-qa'
const FINISHED = /^(completed|cancelled)$/i

/** The customer's open orders in the given /order bodies, as {id, slot} where slot is the word the details route needs ("Morning"). */
export function openOrdersOf(bodies, mobile) {
  if (!mobile) return []
  const seen = new Map()
  for (const body of bodies) {
    if (!Array.isArray(body?.order)) continue
    for (const o of body.order) {
      if (String(o?.userId?.mobile) !== String(mobile) || !o?.id || FINISHED.test(String(o.status ?? ''))) continue
      seen.set(o.id, { id: o.id, slot: String(o.timeslot_id?.label ?? 'Morning Slot').replace(/\s*slot$/i, '') || 'Morning' })
    }
  }
  return [...seen.values()]
}

/** Opens one order's details and cancels it with a QA reason; throws when the dialog is missing. */
export async function cancelOrder(session, { id, slot }) {
  await session.goto(`/pickup-schedule/occ-info-details/${id}/${slot}`)
  const page = session.page
  await page.getByRole('button', { name: 'CANCEL PICKUP' }).click()
  const dialog = page.locator('.ant-modal, [role="dialog"]').first()
  try {
    await dialog.getByText(CANCEL_REASON).waitFor({ timeout: 15000 })
  } catch {
    throw new Error(`The cancel dialog did not open for order ${id}, so it was not cancelled: cancel it by hand in the admin panel`)
  }
  await dialog.getByText(CANCEL_REASON).click()
  await dialog.locator('textarea').fill(NOTE)
  await dialog.getByRole('button', { name: 'Cancel pickup' }).click()
  await page.waitForURL(/list-pickup-schedule/, { timeout: 20000 })
}

/** Cancels every open order of the customer (or, with keep, only reports them). Returns {cancelled, ids} and, with keep, {kept}. */
export async function cancelCustomerOrders(session, mobile, { find, cancel = cancelOrder, keep = false } = {}) {
  const open = await (find ?? (async () => openOrdersOf([await searchCustomerOrders(session, mobile, 'Ongoing')], mobile)))(session, mobile)
  if (keep) return { cancelled: 0, ids: [], kept: open.map((o) => o.id) }
  for (const o of open) await cancel(session, o)
  return { cancelled: open.length, ids: open.map((o) => o.id) }
}

/** Reads from the Web Admin through an AdminSession. Every wait is a poll on a real condition. */
import { pollUntil, withReauth } from '../wait.mjs'
import { findExecutive } from './executive.mjs'
import { parseListRow, parseOcc, parseStock } from '../parsers.mjs'

const OCC_RE = /occ-info-details\/([0-9a-f-]{36})\/([0-9a-f-]{36})/

export function idsFromHref(href) {
  const m = OCC_RE.exec(href)
  return m ? { orderId: m[1], slotId: m[2] } : null
}

const WAREHOUSE_HREF = /warhouse-details\/([0-9a-f-]{36})/

/** A sidebar warehouse link → {name, id}, or null when the link is something else. */
export function warehouseFromLink({ text, href }) {
  const m = WAREHOUSE_HREF.exec(href ?? '')
  return m ? { name: String(text).trim(), id: m[1] } : null
}

/** Number of filled (yellow) stars in a list of star fill colours. */
export function starsFromFills(fills) {
  return fills.filter((f) => String(f).toLowerCase() === '#fadb14').length
}

/** Human-readable differences between two views of the same facts; empty when they agree. */
export function compareViews(a, b) {
  const out = []
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = JSON.stringify(a[key])
    const y = JSON.stringify(b[key])
    if (x !== y) out.push(`${key}: ${x ?? 'missing'} vs ${y ?? 'missing'}`)
  }
  return out
}

const POLL = { timeoutMs: 45000, intervalMs: 500 }
const mainText = (page) =>
  page.evaluate(() => (document.querySelector('main') || document.body).innerText.replace(/\n+/g, ' | '))
function ROWS() {
  return [...document.querySelectorAll('tbody tr')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)
}
const listRows = (page) => page.evaluate(ROWS)
function CLICK_SLOT_TAB(name) {
  const b = [...document.querySelectorAll('button.eco-slot-tab-btn')].find((x) => x.innerText.includes(name))
  if (!b) return null
  b.click()
  return true
}

/** Opens the list page and returns the first matching row's text, or null when the list loaded without our customer. */
async function findListRow(s, { kind, mobile, slot, date }, opts) {
  const poll = { ...POLL, ...opts }
  await withReauth(s, () => s.goto(`/pickup-schedule/list-pickup-schedule/${kind}`))
  if (kind === 'Ongoing' && slot) {
    await pollUntil(
      () => s.page.evaluate(CLICK_SLOT_TAB, slot),
      { ...poll, what: `the ${slot} slot tab` }
    )
  }
  // a busy city has hundreds of orders and the list shows only the first 100, oldest first: let the server narrow it to this customer
  await pollUntil(
    async () => {
      const box = s.page.getByPlaceholder('Search').first()
      if (!(await box.count())) return null
      await box.fill(mobile)
      await box.press('Enter')
      return true
    },
    { ...poll, what: 'the list search box' }
  )
  try {
    return await pollUntil(
      async () => {
        const rows = await listRows(s.page)
        if (rows.some((r) => /No pickup orders found/i.test(r))) return { row: null }
        const hit = rows.find((r) => r.includes(mobile) && (!date || r.includes(date)))
        return hit ? { row: hit } : null
      },
      { ...poll, what: `a ${kind} row for ${mobile}` }
    ).then((r) => r.row)
  } catch (err) {
    if (/^Timed out/.test(err.message)) return null
    throw err
  }
}

/** Status phrase of the customer's first row in the Ongoing or Completed list, or null. */
export async function readListStatus(s, { kind, mobile, slot = null }, opts = {}) {
  const row = await findListRow(s, { kind, mobile, slot }, opts)
  return row ? parseListRow(row).status : null
}

/** Finds an order's ids by opening its View button; looks in Ongoing (for the slot) and then in Completed. */
export async function findOrderIds(s, { mobile, date, slot }, opts = {}) {
  for (const kind of ['Ongoing', 'Completed']) {
    const row = await findListRow(s, { kind, mobile, slot: kind === 'Ongoing' ? slot : null, date }, opts)
    if (!row) continue
    let rowLoc = s.page.locator('tbody tr').filter({ hasText: mobile })
    if (date) rowLoc = rowLoc.filter({ hasText: date })
    const view = rowLoc.getByRole('button', { name: /view/i }).first()
    await view.click()
    await s.page.waitForURL(OCC_RE, { timeout: 30000 })
    const ids = idsFromHref(s.page.url())
    if (ids) return ids
  }
  throw new Error(`No order found for ${mobile}${date ? ` on ${date}` : ''}`)
}

/** The order page has rendered its customer section. (The money section only exists once the pickup is closed.) */
export function isOccLoaded(text) {
  return /Customer name/.test(text) && /Mobile number/.test(text)
}

const hasMoneySection = (text) => /Amount received/.test(text)

async function openOcc(s, { orderId, slotId }, opts, ready = isOccLoaded) {
  await withReauth(s, () => s.goto(`/pickup-schedule/occ-info-details/${orderId}/${slotId}`))
  return pollUntil(
    async () => {
      const text = await mainText(s.page)
      return ready(text) ? text : null
    },
    { ...POLL, ...opts, what: 'the order page to finish loading' }
  )
}

/** Materials, money, payment mode and how many stepper steps are finished, from the OCC page. */
export async function readOcc(s, ids, opts = {}) {
  const text = await openOcc(s, ids, opts, hasMoneySection)
  const stepsFinished = await s.page.evaluate(() => document.querySelectorAll('.ant-steps-item-finish').length)
  return { ...parseOcc(text), stepsFinished }
}

/** The customer's security code: the value of the disabled textbox under "Verification code". */
export async function readPickupCode(s, ids, opts = {}) {
  await openOcc(s, ids, opts)
  return pollUntil(
    () => s.page.evaluate(() => {
      const label = [...document.querySelectorAll('main *')].find((e) => e.children.length === 0 && /verification code/i.test(e.innerText || ''))
      const box = label?.closest('div')?.parentElement
      const v = box?.querySelector('input')?.value
      return v && /^\d{4}$/.test(v) ? v : null
    }),
    { ...POLL, ...opts, what: 'the verification code' }
  )
}

/** In-house kg and value per category from the warehouse's Stock Summary. */
export async function readStock(s, warehouseId, opts = {}) {
  await withReauth(s, () => s.goto(`/warhouse-and-manager/warhouse-details/${warehouseId}`))
  // A warehouse that has never received stock shows the heading and total but no rows: after the page has stayed that way for a few reads it is empty
  // (a table still loading looks the same for a moment, so one empty read is not enough).
  let emptyReads = 0
  const raw = await pollUntil(
    async () => {
      const seen = await s.page.evaluate(() => {
        const rows = [...document.querySelectorAll('main tbody tr')]
          .map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))
          .filter((c) => c.length > 3 && /\d/.test(c.join('')) && /[A-Za-z]/.test(c.join('')))
        const text = document.querySelector('main')?.innerText ?? ''
        return { rows, heading: /Total stock summary/i.test(text), total: (text.match(/Total stock summary\s*₹\s*([\d,.]+)/) || [])[1] }
      })
      if (seen.rows.length && seen.total) return { total: seen.total, rows: seen.rows }
      emptyReads = seen.heading && !seen.rows.length ? emptyReads + 1 : 0
      return emptyReads >= 4 ? { total: seen.total ?? '0', rows: [] } : null
    },
    { ...POLL, ...opts, what: 'the warehouse stock summary' }
  )
  return parseStock(raw)
}

/**
 * Picks an executive on the OCC page. A real assignment makes the app leave the order page for the Ongoing list,
 * so that is what we wait for. Live runs showed the app can assign as soon as the executive is selected, or only
 * after Assign is pressed (and ignore a press that comes too early), or in place without leaving the page, so: done when
 * the page left, or when both the placeholder select and the Assign button are gone; otherwise press Assign when it
 * shows (at most three times). The next step's status check is the real verification.
 * (Waiting for the text "Pickup Executive Assigned" is wrong: the stepper label "Pickup executive assigned"
 * matches it case-insensitively and it passes at once.)
 */
export async function assignExecutive(s, { orderId, slotId, name, path = `/pickup-schedule/occ-info-details/${orderId}/${slotId}`, alreadyOpen = false }, opts = {}) {
  if (!alreadyOpen) await withReauth(s, () => s.goto(path))
  const page = s.page
  const box = page.getByRole('combobox').filter({ hasText: 'Please select pickup executive' })
  await box.click({ timeout: 30000 })
  await page.getByRole('option', { name, exact: true }).click()
  // CSS lookup on purpose: while the dropdown is open the page content is hidden from role lookups.
  const assign = page.locator('button').filter({ hasText: /^Assign$/ }).first()
  let presses = 0
  await pollUntil(
    async () => {
      if (/list-pickup-schedule/.test(page.url())) return true
      const buttonShows = await assign.isVisible().catch(() => false)
      if (buttonShows && presses < 3) {
        presses++
        await assign.click({ timeout: 5000 }).catch(() => {})
        await page.waitForTimeout(1500)
      } else if (!buttonShows && (await box.count()) === 0) {
        return true // assigned in place: both the placeholder select and the Assign button are gone
      }
      return null
    },
    { timeoutMs: opts.timeoutMs ?? 45000, intervalMs: opts.intervalMs ?? 500, what: 'the app to leave the order page after Assign' }
  )
}

/** The first warehouse listed in the sidebar for the selected city: {name, id}. */
export async function discoverWarehouse(s, opts = {}) {
  await withReauth(s, () => s.goto('/dashboard'))
  return pollUntil(
    async () => {
      await s.page.evaluate(() => {
        const b = [...document.querySelectorAll('aside li button')].find((x) => x.innerText.trim() === 'Warehouse')
        if (b && !document.querySelector('a[href*="warhouse-details"]')) b.click()
      })
      const links = await s.page.evaluate(() =>
        [...document.querySelectorAll('a[href*="warhouse-details"]')].map((a) => ({ text: a.innerText, href: a.getAttribute('href') }))
      )
      return links.map(warehouseFromLink).find(Boolean) ?? null
    },
    { ...POLL, ...opts, what: 'a warehouse in the sidebar' }
  )
}

/** The pickup executive's display name (as shown in the assign dropdown), found by mobile number. */
export async function readExecutiveName(s, mobile, opts = {}) {
  // the list is paged (a busy city has many executives), so look through every page, not only the first
  return pollUntil(
    async () => (await withReauth(s, () => findExecutive(s, mobile)))?.name || null,
    { ...POLL, ...opts, what: `the executive with mobile ${mobile}` }
  )
}

/** How many filled stars the order's Rating shows on the OCC page (waits for the money section: the rating sits below it). */
export async function readRatingStars(s, ids, opts = {}) {
  await openOcc(s, ids, opts, hasMoneySection)
  const fills = await s.page.evaluate(() => {
    const label = [...document.querySelectorAll('main *')].find((e) => e.children.length === 0 && /^Rating$/.test((e.innerText || '').trim()))
    const box = label?.closest('div')?.parentElement
    return [...(box?.querySelectorAll('svg') || [])].map((svg) => svg.getAttribute('fill') || '')
  })
  return starsFromFills(fills)
}

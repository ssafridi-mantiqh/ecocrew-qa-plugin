/** Reads from the Web Admin through an AdminSession. Every wait is a poll on a real condition. */
import { pollUntil, withReauth } from '../wait.mjs'
import { parseListRow, parseOcc, parseStock } from '../parsers.mjs'

const OCC_RE = /occ-info-details\/([0-9a-f-]{36})\/([0-9a-f-]{36})/

export function idsFromHref(href) {
  const m = OCC_RE.exec(href)
  return m ? { orderId: m[1], slotId: m[2] } : null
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
const listRows = (page) =>
  page.evaluate(() => [...document.querySelectorAll('tbody tr')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean))

/** Opens the list page and returns the first matching row's text, or null when the list loaded without our customer. */
async function findListRow(s, { kind, mobile, slot, date }, opts) {
  const poll = { ...POLL, ...opts }
  await withReauth(s, () => s.goto(`/pickup-schedule/list-pickup-schedule/${kind}`))
  if (kind === 'Ongoing' && slot) {
    await pollUntil(
      () => s.page.evaluate((name) => {
        const b = [...document.querySelectorAll('button.eco-slot-tab-btn')].find((x) => x.innerText.includes(name))
        if (!b) return null
        b.click()
        return true
      }, slot),
      { ...poll, what: `the ${slot} slot tab` }
    )
  }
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
    const view = s.page.locator('tbody tr').filter({ hasText: mobile }).filter({ hasText: date }).getByRole('button', { name: /view/i }).first()
    await view.click()
    await s.page.waitForURL(OCC_RE, { timeout: 30000 })
    const ids = idsFromHref(s.page.url())
    if (ids) return ids
  }
  throw new Error(`No order found for ${mobile} on ${date}`)
}

async function openOcc(s, { orderId, slotId }, opts) {
  await withReauth(s, () => s.goto(`/pickup-schedule/occ-info-details/${orderId}/${slotId}`))
  return pollUntil(
    async () => {
      const text = await mainText(s.page)
      return /Amount received/.test(text) ? text : null
    },
    { ...POLL, ...opts, what: 'the order page to finish loading' }
  )
}

/** Materials, money, payment mode and how many stepper steps are finished, from the OCC page. */
export async function readOcc(s, ids, opts = {}) {
  const text = await openOcc(s, ids, opts)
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
  const raw = await pollUntil(
    () => s.page.evaluate(() => {
      const rows = [...document.querySelectorAll('main tbody tr')]
        .map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))
        .filter((c) => c.length > 3 && /\d/.test(c.join('')) && /[A-Za-z]/.test(c.join('')))
      const total = (document.querySelector('main').innerText.match(/Total stock summary\s*₹\s*([\d,.]+)/) || [])[1]
      return rows.length && total ? { total, rows } : null
    }),
    { ...POLL, ...opts, what: 'the warehouse stock summary' }
  )
  return parseStock(raw)
}

/** Picks an executive on the OCC page and presses Assign; waits for the success toast. */
export async function assignExecutive(s, { orderId, slotId, name }, opts = {}) {
  await withReauth(s, () => s.goto(`/pickup-schedule/occ-info-details/${orderId}/${slotId}`))
  const page = s.page
  const box = page.getByRole('combobox').filter({ hasText: 'Please select pickup executive' })
  await box.click({ timeout: 30000 })
  await page.getByRole('option', { name, exact: true }).click()
  await page.getByRole('button', { name: 'Assign', exact: true }).first().click()
  await page.getByText('Pickup Executive Assigned').first().waitFor({ timeout: opts.timeoutMs ?? 30000 })
}

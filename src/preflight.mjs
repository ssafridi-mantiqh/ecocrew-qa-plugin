/** Read-only checks before a run: what is wrong or left over, and what the User App needs. */
import { pollUntil, withReauth } from './wait.mjs'
import { readListStatus } from './admin/checks.mjs'

const MSG = Object.freeze({
  closeout: 'Finish the earlier order in the User App (tip and rating) before placing a new one',
  ongoing: 'An order for this customer is still open in admin Ongoing',
  limit: 'No slot limit above 0 for the target date in this city',
  city: 'Selected city does not match the configured city',
  warehouse: 'No active warehouse found in this city',
  executive: 'The configured pickup executive was not found in this city',
  unknownScreen: 'The User App is on an unexpected screen; open its home screen and run again'
})

/** Turns the gathered facts into blocking problems, warnings and what the User App needs. */
export function decidePreflight(f) {
  const blocking = []
  const warnings = []
  if (!f.cityOk) blocking.push(MSG.city)
  if (!f.warehouseActive) blocking.push(MSG.warehouse)
  if (!f.executiveExists) blocking.push(MSG.executive)
  if (!f.groupHasLimit) blocking.push(MSG.limit)
  if (f.adminOngoingForCustomer > 0) blocking.push(MSG.ongoing)
  let userApp = 'unknown'
  switch (f.userAppScreen) {
    case 'login':
      userApp = 'needs-login'
      break
    case 'home-with-raise-request':
      userApp = 'ready'
      break
    case 'home-with-track-pickup':
      userApp = 'needs-closeout'
      warnings.push(MSG.closeout)
      break
    default:
      warnings.push(MSG.unknownScreen)
  }
  return { blocking, warnings, userApp }
}

function allTexts(node, out = []) {
  const a = node?.attributes ?? {}
  for (const t of [a.text, a.accessibilityText]) if (typeof t === 'string' && t) out.push(t)
  for (const c of node?.children ?? []) allTexts(c, out)
  return out
}

/** Which User App screen a Maestro hierarchy shows. "Track Pickup" wins over "Raise Request" (conservative). */
export function classifyUserAppScreen(hierarchy) {
  const texts = allTexts(hierarchy)
  if (texts.includes('WELCOME TO ECOCREW')) return 'login'
  if (texts.includes('Track Pickup')) return 'home-with-track-pickup'
  if (texts.includes('Raise Request')) return 'home-with-raise-request'
  return 'other'
}

/** Calendar cell text such as "01 2 0 / 20" → {day, limit}; cells without a "/ limit" are skipped. */
export function parseCalendarCells(cells) {
  const out = []
  for (const text of cells) {
    const day = /^(\d{1,2})\b/.exec(text)
    const limits = [...text.matchAll(/\/\s*(\d+)/g)].map((m) => Number(m[1]))
    if (day && limits.length) out.push({ day: Number(day[1]), limit: Math.max(...limits) })
  }
  return out
}

const POLL = { timeoutMs: 45000, intervalMs: 500 }
const cellTexts = (page) =>
  page.evaluate(() => [...document.querySelectorAll('tbody td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))

/** Reads the facts from the admin (super admin session) and the User App screen. No taps, no changes. */
export async function gatherFacts({ config, sessions, maestro, today = new Date() }) {
  const s = sessions.superAdmin
  const cities = await Promise.all(Object.values(sessions).map((x) => x.currentCity()))
  const cityOk = cities.every((c) => c === config.city.name)

  await withReauth(s, () => s.goto('/master-directory/groups-pincodes'))
  const cells = await pollUntil(async () => {
    const c = await cellTexts(s.page)
    return c.some((t) => /\//.test(t)) ? c : null
  }, { ...POLL, what: 'the group calendar' })
  const groupHasLimit = parseCalendarCells(cells).some((c) => c.day >= today.getDate() && c.limit > 0)

  await withReauth(s, () => s.goto('/master-directory/warehouse-and-manager/warehouse-list'))
  const warehouseActive = await pollUntil(
    () => s.page.evaluate(() => {
      const rows = [...document.querySelectorAll('tbody tr')].filter((r) => r.querySelectorAll('td').length > 3)
      if (!rows.length) return null
      return rows.some((r) => [...r.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Block'))
    }),
    { ...POLL, what: 'the warehouse list' }
  ).catch((e) => (/^Timed out/.test(e.message) ? false : Promise.reject(e)))

  await withReauth(s, () => s.goto('/master-directory/pickup-executives/list-pickup-executives'))
  const executiveExists = await pollUntil(
    () => s.page.evaluate((mobile) => {
      const rows = [...document.querySelectorAll('tbody tr')].map((r) => r.innerText.replace(/\s+/g, ' '))
      return rows.length ? rows.some((r) => r.includes(mobile)) : null
    }, config.executive.mobile),
    { ...POLL, what: 'the executive list' }
  ).catch((e) => (/^Timed out/.test(e.message) ? false : Promise.reject(e)))

  let adminOngoingForCustomer = 0
  for (const slot of ['Morning', 'Evening']) {
    if ((await readListStatus(s, { kind: 'Ongoing', mobile: config.customer.mobile, slot })) !== null) adminOngoingForCustomer++
  }

  const userAppScreen = classifyUserAppScreen(await maestro.hierarchy())
  return { cityOk, warehouseActive, groupHasLimit, executiveExists, adminOngoingForCustomer, userAppScreen }
}

/** Gathers then decides; the facts are attached so a report can show them. */
export async function runPreflight(o) {
  const facts = await gatherFacts(o)
  return { ...decidePreflight(facts), facts }
}

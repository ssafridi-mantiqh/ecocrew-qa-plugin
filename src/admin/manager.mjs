/** Master directory > Warehouse and manager: the Warehouse tab and the Manager tab. Managers cannot be deleted, only blocked. */
import { makeExecutiveData } from './executive.mjs'

const LIST = '/master-directory/warehouse-and-manager/warehouse-list'

/** A recognisable throwaway manager: QA-<run>-Manager name, the executive's 90000xxxxx mobile and random password. */
export function makeManagerData(runId, { city }, rng = Math.random) {
  const base = makeExecutiveData(runId, { city }, rng)
  const tag = String(runId).split('-').pop()
  return { ...base, managerName: `QA-${tag}-Manager` }
}

function ROWS() {
  return [...document.querySelectorAll('main tbody tr.ant-table-row')].filter((e) => e.offsetParent)
    .map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))
}
function CLICK_NEXT() {
  const next = document.querySelector('.ant-pagination-next:not(.ant-pagination-disabled)')
  if (!next) return false
  next.click()
  return true
}
function CLICK_BLOCK(mobile) {
  const row = [...document.querySelectorAll('main tbody tr.ant-table-row')].find((r) => r.offsetParent && r.querySelectorAll('td')[2]?.innerText.trim() === mobile)
  const b = row && [...row.querySelectorAll('td:last-child button')].find((x) => x.innerText.trim() === 'Block')
  if (!b) return false
  b.click()
  return true
}

async function openTab(s, tab) {
  await s.goto(LIST)
  await s.page.waitForSelector('main tbody tr.ant-table-row', { timeout: 30000 })
  await s.page.locator('.ant-tabs-tab', { hasText: new RegExp(`^${tab}$`) }).first().click()
  await s.page.waitForTimeout(2500)
}

/** The area name of the first warehouse listed for the header city: the new manager is assigned there. Null when none. */
export async function firstWarehouseArea(s) {
  await openTab(s, 'Warehouse')
  return (await s.page.evaluate(ROWS))[0]?.[1] ?? null
}

/** The Manager tab row for this mobile as {name, mobile, warehouse, status, actions}, looking through every page, or null. */
export async function findManager(s, mobile) {
  await openTab(s, 'Manager')
  for (let pages = 0; pages < 30; pages++) {
    const hit = (await s.page.evaluate(ROWS)).find((c) => c[2] === mobile)
    if (hit) return { name: hit[1], mobile: hit[2], warehouse: hit[3], status: hit[4], actions: hit.at(-1) }
    if (!(await s.page.evaluate(CLICK_NEXT))) return null
    await s.page.waitForTimeout(1500)
  }
  return null
}

/** The Warehouse tab's Manager cell for the warehouse with this area name (null when no such warehouse row). */
export async function warehouseManagers(s, area) {
  await openTab(s, 'Warehouse')
  for (let pages = 0; pages < 30; pages++) {
    const hit = (await s.page.evaluate(ROWS)).find((c) => c[1] === area)
    if (hit) return hit[4] ?? ''
    if (!(await s.page.evaluate(CLICK_NEXT))) return null
    await s.page.waitForTimeout(1500)
  }
  return null
}

/** What differs between what the add form was given and what the Manager tab row shows. Empty when it matches. */
export function judgeManagerRow(entered, warehouse, row) {
  if (!row) return ['The new manager is not in the Manager tab']
  const problems = []
  if (row.name !== entered.managerName) problems.push(`Manager name: entered "${entered.managerName}", the list shows "${row.name}"`)
  if (row.mobile !== entered.mobile) problems.push(`Mobile: entered ${entered.mobile}, the list shows ${row.mobile}`)
  if (!String(row.warehouse).includes(warehouse)) problems.push(`Assigned warehouse: chose "${warehouse}", the list shows "${row.warehouse}"`)
  if (!String(row.status ?? '').trim()) problems.push('The list shows no status for the new manager')
  return problems
}

/** The warehouse the manager was assigned to must name the manager in its own row of the Warehouse tab. */
export function judgeWarehouseShowsManager(name, warehouse, managerCell) {
  if (managerCell === null) return [`The warehouse "${warehouse}" is not in the Warehouse tab`]
  return String(managerCell).includes(name) ? [] : [`The Warehouse tab row for "${warehouse}" does not name the new manager "${name}" (it shows "${managerCell}")`]
}

/** Presses Block on the Manager tab row with this mobile and confirms the popover if one appears. */
export async function blockManager(s, mobile) {
  await openTab(s, 'Manager')
  for (let pages = 0; pages < 30; pages++) {
    if (await s.page.evaluate(CLICK_BLOCK, mobile)) {
      await s.page.waitForTimeout(1000)
      const yes = s.page.locator('.ant-popconfirm').getByRole('button', { name: 'Yes' })
      if (await yes.count()) await yes.first().click() // not yet seen live for managers; the executive Block asks "Yes/No"
      await s.page.waitForTimeout(2000)
      return
    }
    if (!(await s.page.evaluate(CLICK_NEXT))) break
    await s.page.waitForTimeout(1500)
  }
  throw new Error(`No manager with mobile ${mobile} was found in the Manager tab`)
}

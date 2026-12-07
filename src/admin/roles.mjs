/** Admin users > Roles (edit dialog tree), the signed-in admin's sidebar, and direct-URL access checks. */
import { NotApplicable } from '../not-applicable.mjs'

/**
 * Rows are {name, checked, disabled} read from the role dialog's module tree. The rows after "Warehouse" are the
 * cities and warehouses the role may see (scope), not modules.
 */
export function parseTreeRows(rows) {
  const at = rows.findIndex((r) => r.name === 'Warehouse')
  const modules = at === -1 ? rows : rows.slice(0, at + 1)
  const scopeRows = at === -1 ? [] : rows.slice(at + 1)
  return {
    granted: modules.filter((r) => r.checked && !r.disabled).map((r) => r.name),
    notGranted: modules.filter((r) => !r.checked && !r.disabled).map((r) => r.name),
    hqOnly: rows.filter((r) => r.disabled).map((r) => r.name),
    scope: scopeRows.filter((r) => r.checked && !r.disabled).map((r) => r.name)
  }
}

const WAREHOUSE_PARENTS = ['Warehouse']

/** Sidebar labels without the warehouse names listed under Warehouse; each label once; glued labels split. */
export function parseSidebarItems(items) {
  const out = []
  let afterWarehouse = false
  for (const raw of items) {
    for (const part of raw.trim().replace(/([a-z])([A-Z])/g, '$1\n$2').split('\n')) {
      const item = part.trim()
      if (afterWarehouse || out.includes(item)) continue
      out.push(item)
      if (WAREHOUSE_PARENTS.includes(item)) afterWarehouse = true
    }
  }
  return out
}

/** Tree label -> the label the sidebar uses. Children that the sidebar folds into one entry map to that entry. */
const ALIASES = {
  'B2B Pickup orders': 'B2B pickups',
  Ratecard: 'Rate card',
  'Payment mode': 'Payment modes',
  Faqs: 'FAQs',
  'Customer issues users': 'Customer issues',
  'Customer issues business': 'Customer issues',
  'Customer issues Pickups / Delivery agents': 'Customer issues',
  'Customer issues warehouse manager': 'Customer issues',
  'Customer issues driver': 'Customer issues'
}

/** Groups the sidebar shows whenever one of their children is granted (the tree does not check the group itself). */
const PARENTS = {
  'Cancellation reason': ['Cancel Pickup orders', 'Cancel eco store'],
  'Master directory': ['Cancellation reason', 'Cancel Pickup orders', 'Cancel eco store', 'Pickup executive', 'Executive comments', 'Warehouse / Manager', 'Eco store', 'FAQs', 'Rate card', 'Payment modes', 'NGOs', 'Configuration', 'Outward client', 'Drives', 'Groups / Pincodes', 'Festive offers', 'Fleet', 'City', 'Razorpay ledgers'],
  Settlements: ['Pickup expenses', 'Warehouse expenses', 'Admin expenses', 'NGO payments', 'Referrals']
}

/** What the sidebar should show for a parsed role: renamed modules, implied parent groups, Dashboard, and Warehouse when scoped. */
export function expectedSidebar(parsed) {
  const shown = new Set(['Dashboard'])
  for (const name of parsed.granted) if (name !== 'Franchise') shown.add(ALIASES[name] ?? name)
  for (const [parent, children] of Object.entries(PARENTS)) if (children.some((c) => shown.has(c))) shown.add(parent)
  if ((parsed.scope ?? []).length) shown.add('Warehouse')
  return [...shown]
}

/** 'blocked' (not granted), 'signed-out' (sign-in page) or 'loads'. probeUrl may also return 'timeout'. */
export function classifyPage({ url, text }) {
  if (url.includes('/auth/sign-in')) return 'signed-out'
  if (/not (been )?granted/i.test(text)) return 'blocked'
  return 'loads'
}

function CLICK_EDIT(role) {
  const row = [...document.querySelectorAll('main tbody tr')].find((r) => r.querySelectorAll('td')[1]?.innerText.trim() === role)
  const button = row?.querySelector('td:last-child button')
  if (!button) return false
  button.click()
  return true
}
function CLICK_NEXT() {
  const next = document.querySelector('.ant-pagination-next:not(.ant-pagination-disabled)')
  if (!next) return false
  next.click()
  return true
}
function TREE_ROWS() {
  const dialog = document.querySelector('[role="dialog"]')
  return [...dialog.querySelectorAll('.eco-admin-tree-row')].map((r) => {
    const box = r.querySelector('input[type="checkbox"]')
    return { name: r.innerText.replace(/\s+/g, ' ').trim(), checked: !!box?.checked, disabled: !!box?.disabled }
  })
}

/** Opens a role's edit dialog and its module list. Returns the dialog locator. */
async function openRoleTree(s, role) {
  await s.goto('/admin-users')
  await s.page.waitForSelector('main tbody tr', { timeout: 30000 })
  await s.page.waitForTimeout(1500)
  // the Roles tab has a Search box: use it so the role is found whichever page it would be on
  const search = s.page.locator('main .eco-admin-search-input')
  if ((await search.count()) > 0) {
    await search.first().fill(role)
    await s.page.keyboard.press('Enter')
    await s.page.waitForTimeout(2500)
  }
  let opened = false
  // the first page may still be loading: look a few times before concluding the role is not there
  for (let look = 0; look < 12 && !opened; look++) {
    opened = await s.page.evaluate(CLICK_EDIT, role)
    if (!opened) await s.page.waitForTimeout(1500)
  }
  for (let pages = 0; pages < 20 && !opened; pages++) {
    if (!(await s.page.evaluate(CLICK_NEXT))) break
    await s.page.waitForTimeout(1500)
    opened = await s.page.evaluate(CLICK_EDIT, role)
  }
  if (!opened) throw new Error(`Role "${role}" was not found in Admin users > Roles`)
  const dialog = s.page.locator('[role="dialog"]').first()
  await dialog.waitFor()
  await s.page.waitForTimeout(1000)
  // the module tree only renders once the chip field is opened: click "+ N more", or the field label when nothing is hidden
  const more = dialog.getByText(/\+ \d+ more/)
  await (((await more.count()) > 0 ? more : dialog.getByText('Accessible modules')).first()).click()
  await s.page.waitForTimeout(1000)
  return dialog
}

/** The modules a role grants, read from its edit dialog. The dialog is left without saving. */
export async function readRoleModules(s, role) {
  await openRoleTree(s, role)
  const rows = await s.page.evaluate(TREE_ROWS)
  await s.page.keyboard.press('Escape')
  await s.page.keyboard.press('Escape')
  return parseTreeRows(rows)
}

function SET_MODULE({ name, checked }) {
  const dialog = document.querySelector('[role="dialog"]')
  const row = [...dialog.querySelectorAll('.eco-admin-tree-row')].find((r) => r.innerText.replace(/\s+/g, ' ').trim() === name)
  const box = row?.querySelector('input[type="checkbox"]')
  if (!box || box.disabled) return { found: false, changed: false }
  if (box.checked === checked) return { found: true, changed: false }
  box.click()
  return { found: true, changed: true }
}

/**
 * Ticks or unticks one module of a role and saves, only when that changes something. Changes data: the caller
 * must put the module back (see chains/role-edit-takes-effect.yaml, which restores it in its cleanup).
 */
export async function setRoleModule(s, role, moduleName, checked) {
  await openRoleTree(s, role)
  const res = await s.page.evaluate(SET_MODULE, { name: moduleName, checked })
  if (!res.found) {
    await s.page.keyboard.press('Escape')
    await s.page.keyboard.press('Escape')
    throw new Error(`Module "${moduleName}" was not found (or is HQ-only) in the role's module list`)
  }
  if (res.changed) {
    await s.page.getByRole('button', { name: 'Save' }).click()
    await s.page.waitForTimeout(2500)
  } else {
    await s.page.keyboard.press('Escape')
    await s.page.keyboard.press('Escape')
  }
  return { changed: res.changed }
}

function SIDEBAR_ITEMS() {
  return [...document.querySelectorAll('aside li')].map((l) => l.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)
}

/** The labels the signed-in admin's sidebar shows (warehouse names left out). */
export async function readSidebar(s) {
  await s.page.waitForSelector('aside li', { timeout: 30000 }).catch(() => {})
  return parseSidebarItems(await s.page.evaluate(SIDEBAR_ITEMS))
}

function SIDEBAR_GROUPS() {
  return [...document.querySelectorAll('aside .ec-sider-submenu > .ec-sider-submenu-title, aside .ant-menu-submenu > .ant-menu-submenu-title')].map((t) => t.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)
}

/** Labels of sidebar parents that only open a submenu (they are headings, not pages). */
export async function readSidebarGroups(s) {
  return s.page.evaluate(SIDEBAR_GROUPS)
}

function PAGE_TEXT() { return (document.querySelector('main') || document.body).innerText }

/** Types a module URL directly and reports whether it loads, is blocked, or signed the admin out. */
export async function probeUrl(s, path) {
  for (let attempt = 1; ; attempt++) {
    try {
      await s.goto(path)
      break
    } catch (err) {
      if (err.code === 'AUTH') return 'signed-out'
      if (err.name !== 'TimeoutError') throw err
      if (attempt >= 2) return 'timeout' // the sandbox is sometimes slow: one retry, then say so
    }
  }
  await s.page.waitForTimeout(1500)
  return classifyPage({ url: s.page.url(), text: await s.page.evaluate(PAGE_TEXT) })
}

// an admin's assignedRoles[].id is not the role's a_id: the link is the name (adminType = a_role), OBSERVED 2026-12-07
const roleNameOf = (r) => String(r?.adminType ?? '').trim()
const sameEmail = (e) => String(e ?? '').trim().toLowerCase()

/**
 * Admin users > Admins against Admin users > Roles (both from the API): every role an admin holds still exists,
 * every admin has a name, an email and a role, and no email is used twice.
 */
export function judgeAdminUsers({ admins, roles }) {
  const names = new Set(roles.map((r) => String(r.a_role).trim()))
  const problems = []
  const seen = new Set()
  for (const a of admins) {
    const who = `Admin "${a.name || a.id}"`
    for (const r of a.assignedRoles ?? []) if (!names.has(roleNameOf(r))) problems.push(`${who} holds role "${roleNameOf(r)}", which is not on the Roles tab (deleted or renamed)`)
    if (!/^\S+@\S+\.\S+$/.test(String(a.email ?? '').trim())) problems.push(`${who} has no valid email`)
    else if (seen.has(sameEmail(a.email))) problems.push(`${who} has the same email as another admin`)
    seen.add(sameEmail(a.email))
    if (!(a.assignedRoles ?? []).length) problems.push(`${who} has no role`)
  }
  return problems
}

/** The Admins table's rows ([Sl, Name, Email, Admin role, City, Action]) against the API page it came from. */
export function judgeAdminTable(apiPage, uiRows) {
  const problems = uiRows.length === apiPage.length ? [] : [`The Admins table shows ${uiRows.length} rows but the API page has ${apiPage.length}`]
  const rowFor = new Map(uiRows.map((r) => [sameEmail(r[2]), r]))
  for (const a of apiPage) {
    const row = rowFor.get(sameEmail(a.email))
    const who = `Admin "${a.name || a.id}"`
    if (!row) { problems.push(`${who} is in the API page but not in the table`); continue }
    const norm = (list) => list.map((x) => String(x).trim()).filter(Boolean).sort().join(', ')
    const want = norm((a.assignedRoles ?? []).map(roleNameOf))
    const shown = norm(row[3].split(','))
    if (shown !== want) problems.push(`${who}: the table shows role(s) "${shown}" but the API has "${want}"`)
    // the action offered is the opposite of the state: Block for an active admin, Unblock for a blocked one
    const action = row[5].trim()
    if (action === 'Unblock' && !a.isBlocked) problems.push(`${who}: the table offers Unblock (blocked) but the API says active`)
    if (action === 'Block' && a.isBlocked) problems.push(`${who}: the table offers Block (active) but the API says blocked`)
  }
  return problems
}

/** Opens Admin users > Admins, reads every admin and role from the API (one large page each) and the table, and returns the problems. Read-only. */
export async function checkAdminUsers(s) {
  await s.goto('/admin-users')
  const first = await s.waitForResponse('/admin-auth/admins?', () => s.page.getByText('Admins', { exact: true }).first().click())
  const authorization = (await first.request().allHeaders()).authorization
  const get = async (path) => {
    const u = new URL(first.url())
    u.pathname = u.pathname.replace(/admin-auth\/admins$/, path)
    u.searchParams.set('page', '1')
    u.searchParams.set('limit', '1000')
    const res = await s.context.request.get(u.toString(), { headers: { authorization } })
    if (!res.ok()) throw new Error(`${path} answered ${res.status()}`)
    return res.json()
  }
  const admins = (await get('admin-auth/admins')).result ?? []
  const roles = (await get('admin-roles')).data ?? []
  if (!admins.length) throw new NotApplicable('There are no admins on Admin users > Admins')
  // this page has no <main>; both tabs' tables are in the page, so only the visible rows count
  await s.page.waitForSelector('tbody tr td >> visible=true', { timeout: 30000 })
  await s.page.waitForTimeout(1000)
  const uiRows = await s.page.evaluate(() => [...document.querySelectorAll('tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)')]
    .filter((r) => r.offsetParent).map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())).filter((c) => c.length >= 6))
  return [...judgeAdminUsers({ admins, roles }), ...judgeAdminTable((await first.json()).result ?? [], uiRows)]
}

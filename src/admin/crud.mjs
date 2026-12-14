/**
 * Add / edit / delete round trips on admin modules whose records the UI can delete again: Master directory > Executive comments,
 * Admin users > Roles, and the one-field Master directory lists in MASTER_RECORDS (cancellation reasons, FAQ categories). Every record
 * carries a QA-<run> name (see qaName) so a leftover is easy to find, and every delete re-reads the list and throws if the record is still there.
 *
 * Modules NOT covered, and why (checked live 2026-12-03): Payment modes, Festive offers and Outward client have no
 * delete (only an ON/OFF switch or edit); cancellation reasons had none then and have a bin icon since (OBSERVED 2026-12-14); NGOs and Feeds categories can be deleted but their forms refuse to save without an image
 * upload, which is a human gate; Time slots and City can be deleted but a new one would change what customers and the apps offer.
 */
import { qaName } from '../chains/mutate.mjs'
import { NotApplicable } from '../not-applicable.mjs'

/** A recognisable throwaway executive comment. The colour is a fixed non-default value: the colour input starts black and refuses to save while untouched. */
export function makeCommentData(runId) {
  return {
    label: qaName(runId, 'comment'),
    color: '#3366cc',
    message: 'QA test comment, safe to delete',
    editedMessage: 'QA test comment (edited), safe to delete'
  }
}

/** Rows are cell arrays: [sl, label, color, message, actions]. */
export function parseCommentRows(rows) {
  return rows.filter((c) => c[1]).map((c) => ({ label: c[1], color: c[2], message: c[3] }))
}

/** Compares a listed record with what was saved; returns the differences as sentences (empty when it matches). */
export function judgeRecord(kind, expected, listed) {
  if (!listed) return [`${kind} "${expected.label ?? expected.name}" is not in the list`]
  const problems = []
  for (const [key, want] of Object.entries(expected)) {
    if (listed[key] === undefined) continue
    const got = Array.isArray(want) ? [...listed[key]].sort().join(', ') : listed[key]
    const wanted = Array.isArray(want) ? [...want].sort().join(', ') : want
    if (String(got).toLowerCase() !== String(wanted).toLowerCase()) problems.push(`${kind} "${expected.label ?? expected.name}": ${key} shows "${got}" but "${wanted}" was saved`)
  }
  return problems
}

const COMMENTS = '/master-directory/executive-comments'
const ROW = 'main tbody tr.ant-table-row'

function COMMENT_ROWS() {
  return [...document.querySelectorAll('main tbody tr.ant-table-row')].map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))
}
export function CLICK_COMMENT_ACTION({ label, edit }) {
  const row = [...document.querySelectorAll('main tbody tr.ant-table-row')].find((r) => r.querySelectorAll('td')[1]?.innerText.trim() === label)
  const buttons = row ? [...row.querySelectorAll('td:last-child button')] : []
  const button = buttons.find((b) => /_edit_/.test(b.className) === edit)
  if (!button) return false
  button.click()
  return true
}

export async function openComments(s) {
  await s.goto(COMMENTS)
  await s.page.waitForSelector(ROW, { timeout: 30000 })
  await s.page.waitForTimeout(2000)
}

async function listedComment(s, label) {
  return parseCommentRows(await s.page.evaluate(COMMENT_ROWS)).find((r) => r.label === label) ?? null
}

/** Waits (re-reading the list on screen) until `ready(record)` holds; returns the last record seen. */
async function waitForComment(s, label, ready, waitMs) {
  const deadline = Date.now() + waitMs
  let hit = null
  do {
    hit = await listedComment(s, label)
    if (ready(hit)) return hit
    await s.page.waitForTimeout(1000)
  } while (Date.now() < deadline)
  return hit
}

/** The listed executive comment with this label, or null. */
export async function findComment(s, label) {
  await openComments(s)
  return listedComment(s, label)
}

/** Creates the comment through the Add dialog and returns the row as listed. CHANGES DATA: delete it afterwards. */
export async function addComment(s, data, { waitMs = 15000 } = {}) {
  await openComments(s)
  await s.page.locator('main button:has-text("Add")').first().click()
  await s.page.waitForTimeout(1500)
  await s.page.locator('#ECommentsForm_label').fill(data.label)
  await s.page.locator('#ECommentsForm_msg').fill(data.message)
  await s.page.locator('#ECommentsForm_color').fill(data.color)
  await s.page.waitForTimeout(500)
  await s.page.locator('[role="dialog"]').getByRole('button', { name: 'SAVE' }).click()
  const hit = await waitForComment(s, data.label, Boolean, waitMs)
  if (!hit) throw new Error(`Comment "${data.label}" did not appear in the list after SAVE, so it may not have been created`)
  return hit
}

/** Changes the message of the comment through its Edit dialog and returns the row as listed afterwards. CHANGES DATA. */
export async function editComment(s, label, message, { waitMs = 15000 } = {}) {
  await openComments(s)
  if (!(await s.page.evaluate(CLICK_COMMENT_ACTION, { label, edit: true }))) throw new Error(`No comment labelled "${label}" is listed, so nothing was edited`)
  await s.page.waitForTimeout(1500)
  await s.page.locator('#ECommentsForm_msg').fill(message)
  await s.page.locator('[role="dialog"]').getByRole('button', { name: 'EDIT' }).click()
  return waitForComment(s, label, (r) => r?.message === message, waitMs)
}

/**
 * Deletes the comment through the row's bin icon and the "Are you sure" popover, then reloads the page and confirms it is gone.
 * Returns false (nothing done) when no such comment is listed, so cleanup can call it after the chain already deleted it.
 */
export async function deleteComment(s, label) {
  await openComments(s)
  if (!(await listedComment(s, label))) return false
  if (!(await s.page.evaluate(CLICK_COMMENT_ACTION, { label, edit: false }))) throw new Error(`The comment "${label}" has no delete button`)
  await s.page.waitForTimeout(1000)
  await s.page.locator('.ant-popconfirm').getByRole('button', { name: 'Yes' }).click()
  await s.page.waitForTimeout(2500)
  if (await findComment(s, label)) throw new Error(`Comment "${label}" is still listed after delete`)
  return true
}

/** The run's throwaway role: a QA- name, a free-text admin type, and two modules to grant (second one added by the edit). */
export function makeRoleData(runId) {
  return { name: qaName(runId, 'role'), adminType: 'QA test role', modules: ['Feeds'], addedModules: ['Feeds', 'Slots'] }
}

const ROLES = '/admin-users'

function CLICK_ROLE_ACTION({ name, edit }) {
  const table = [...document.querySelectorAll('main table')].find((t) => /Accessible modules/.test(t.innerText))
  const row = [...(table?.querySelectorAll('tbody tr') ?? [])].find((r) => r.querySelectorAll('td')[1]?.innerText.trim() === name)
  const buttons = row ? [...row.querySelectorAll('td:last-child button')] : []
  const button = edit ? buttons[0] : buttons[buttons.length - 1]
  if (!button || button.disabled) return false
  button.click()
  return true
}
function TICK_MODULES(names) {
  const dialog = document.querySelector('[role="dialog"]')
  const missing = []
  for (const name of names) {
    const row = [...dialog.querySelectorAll('.eco-admin-tree-row')].find((r) => r.innerText.replace(/\s+/g, ' ').trim() === name)
    const box = row?.querySelector('input[type="checkbox"]')
    if (!box || box.disabled) missing.push(name)
    else if (!box.checked) box.click()
  }
  return missing
}
function CHECKED_MODULES() {
  const dialog = document.querySelector('[role="dialog"]')
  return [...dialog.querySelectorAll('.eco-admin-tree-row')]
    .filter((r) => r.querySelector('input[type="checkbox"]')?.checked)
    .map((r) => r.innerText.replace(/\s+/g, ' ').trim())
}
// the Admins tab's table is in the page too: pick the Roles table by its header
function ROLE_ROW_NAMES() {
  const table = [...document.querySelectorAll('main table')].find((t) => /Accessible modules/.test(t.innerText))
  return [...(table?.querySelectorAll('tbody tr') ?? [])].map((r) => r.querySelectorAll('td')[1]?.innerText.trim()).filter(Boolean)
}

function SEARCH_STATE(query) {
  // the Roles table is told apart from the Admins one (also in the page) by its header; with no match it is replaced by a "No data" notice
  const table = [...document.querySelectorAll('main table')].find((t) => /Accessible modules/.test(t.innerText))
  const names = [...(table?.querySelectorAll('tbody tr') ?? [])].map((r) => r.querySelectorAll('td')[1]?.innerText.trim()).filter(Boolean)
  const q = query.toLowerCase()
  if (!table) return /No data/.test(document.querySelector('main').innerText)
  return names.length > 0 && names.every((n) => n.toLowerCase().includes(q))
}

/**
 * Opens Admin users > Roles and searches for the role name so it is found whichever page it would be on. Returns once the table shows only
 * matches (or "No data"): reading earlier sees the unfiltered first page, and "not listed" would be a false answer.
 */
async function openRoles(s, name) {
  await s.goto(ROLES)
  await s.page.waitForSelector('main tbody tr', { timeout: 30000 })
  await s.page.waitForTimeout(1500)
  const search = s.page.locator('main .eco-admin-search-input')
  if ((await search.count()) < 1) throw new Error('The Roles tab has no search box, so a role cannot be found reliably')
  await search.first().fill(name)
  await s.page.keyboard.press('Enter')
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    await s.page.waitForTimeout(1000)
    if (await s.page.evaluate(SEARCH_STATE, name)) return
  }
  throw new Error(`The role search for "${name}" did not settle in 20 s, so the list cannot be trusted`)
}

async function openModuleTree(s, { adding = false } = {}) {
  const dialog = s.page.locator('[role="dialog"]').first()
  await dialog.waitFor()
  await s.page.waitForTimeout(800)
  const more = dialog.getByText(/\+ \d+ more/)
  if (adding) {
    await dialog.getByText('Select accessible modules', { exact: true }).first().click()
  } else if ((await more.count()) > 0) {
    await more.first().click()
  } else {
    // an Edit form with few modules shows only chips: the label is not clickable, the field under it is (OBSERVED 2026-12-03)
    const box = await dialog.getByText('Accessible modules', { exact: true }).first().boundingBox()
    const frame = await dialog.boundingBox()
    await s.page.mouse.click(frame.x + frame.width / 2, box.y + 40)
  }
  await s.page.waitForTimeout(1000)
  if ((await s.page.locator('[role="dialog"] .eco-admin-tree-row').count()) < 1) {
    await closeDialog(s)
    throw new Error('The module list did not open in the role dialog')
  }
  return dialog
}

async function closeDialog(s) {
  await s.page.keyboard.press('Escape')
  await s.page.keyboard.press('Escape')
  await s.page.waitForTimeout(500)
}

/** True when the role is listed (searching for its name). The list can lag a few seconds behind a save, so `waitMs` allows re-reads. */
export async function roleListed(s, name, { waitMs = 0 } = {}) {
  const deadline = Date.now() + waitMs
  for (;;) {
    await openRoles(s, name)
    if ((await s.page.evaluate(ROLE_ROW_NAMES)).includes(name)) return true
    if (Date.now() >= deadline) return false
  }
}

/** Creates the role through the Add dialog with its modules ticked. CHANGES DATA: delete it afterwards. */
export async function addRole(s, data) {
  await openRoles(s, data.name)
  await s.page.locator('main button:has-text("Add")').first().click()
  await s.page.waitForTimeout(1500)
  await s.page.locator('#role').fill(data.name)
  await s.page.locator('#adminType').fill(data.adminType)
  await openModuleTree(s, { adding: true })
  const missing = await s.page.evaluate(TICK_MODULES, data.modules)
  if (missing.length) {
    await closeDialog(s)
    throw new Error(`Module(s) not found or HQ-only in the role form: ${missing.join(', ')}`)
  }
  await s.page.waitForTimeout(500)
  await s.page.getByRole('button', { name: 'Save' }).click()
  await s.page.waitForTimeout(3500)
  if (!(await roleListed(s, data.name, { waitMs: 20000 }))) throw new Error(`Role "${data.name}" did not appear in the list after Save, so it may not have been created`)
}

/** The modules ticked on the role, read from its Edit dialog (left without saving). Throws if the role is not listed. */
export async function readRoleChecked(s, name) {
  await openRoles(s, name)
  if (!(await s.page.evaluate(CLICK_ROLE_ACTION, { name, edit: true }))) throw new Error(`Role "${name}" is not listed`)
  await openModuleTree(s)
  const checked = await s.page.evaluate(CHECKED_MODULES)
  await closeDialog(s)
  return checked
}

/** Ticks more modules on the role and saves. CHANGES DATA (the role is a throwaway). */
export async function editRoleModules(s, name, modules) {
  await openRoles(s, name)
  if (!(await s.page.evaluate(CLICK_ROLE_ACTION, { name, edit: true }))) throw new Error(`Role "${name}" is not listed, so nothing was edited`)
  await openModuleTree(s)
  const missing = await s.page.evaluate(TICK_MODULES, modules)
  if (missing.length) {
    await closeDialog(s)
    throw new Error(`Module(s) not found or HQ-only in the role form: ${missing.join(', ')}`)
  }
  await s.page.waitForTimeout(500)
  await s.page.getByRole('button', { name: 'Save' }).click()
  await s.page.waitForTimeout(3500)
}

/**
 * Deletes the role through the row's bin icon and its confirmation, then re-reads the list. Returns false (nothing done) when the role
 * is not listed. Only ever call it with a QA-<run> name: a role that is in use has a greyed-out bin and is refused here too.
 */
export async function deleteRole(s, name) {
  if (!String(name).startsWith('QA-')) throw new Error(`Refusing to delete role "${name}": only QA- roles may be deleted`)
  if (!(await roleListed(s, name))) return false
  if (!(await s.page.evaluate(CLICK_ROLE_ACTION, { name, edit: false }))) throw new Error(`The role "${name}" has no usable delete button`)
  await s.page.waitForTimeout(1000)
  await s.page.locator('.ant-popconfirm, [role="dialog"], [role="alertdialog"]').getByRole('button', { name: /^(Yes|Delete|OK|Confirm)$/i }).click()
  await s.page.waitForTimeout(3000)
  if (await roleListed(s, name)) throw new Error(`Role "${name}" is still listed after delete`)
  return true
}

/**
 * Master directory lists whose record is one text field, with an Add dialog, an Edit dialog (pencil icon) and a bin icon. OBSERVED
 * 2026-12-14: the cancellation reason lists now have a bin icon (they had none on 2026-12-03). Only the first tab is used (Admin
 * reasons, FAQ Categories): admin reasons show in the admin's own cancel dialog, not in the apps.
 */
export const MASTER_RECORDS = {
  'pickup-cancel-reason': { title: 'Pickup cancellation reason', path: '/master-directory/cancellation-reason/c-pickeup', input: '#basic_reason', save: 'SAVE', update: 'EDIT' },
  'ecostore-cancel-reason': { title: 'Eco store cancellation reason', path: '/master-directory/cancellation-reason/c-eco-store', input: '#basic_reason', save: 'SAVE', update: 'EDIT' },
  'faq-category': { title: 'FAQ category', path: '/master-directory/faqs/list-faqs', input: '#label', save: 'Save', update: 'Update' }
}

/** The run's throwaway record of this kind: its name, and the name the edit renames it to. */
export function masterRecordNames(runId, kind) {
  if (!MASTER_RECORDS[kind]) throw new Error(`Unknown master record kind "${kind}" (known: ${Object.keys(MASTER_RECORDS).join(', ')})`)
  const name = qaName(runId, kind)
  return { name, edited: `${name}-edited` }
}

/** Problems with the list after a step: `present` must be listed, `absent` must not (names compared exactly). */
export function judgeMasterList(title, names, { present = [], absent = [] }) {
  return [
    ...present.filter((n) => !names.includes(n)).map((n) => `${title} "${n}" is not in the list`),
    ...absent.filter((n) => names.includes(n)).map((n) => `${title} "${n}" is still in the list`)
  ]
}

// the record's name is the second cell (Sl no., Reason / Label, ...)
const MASTER_NAMES = () => [...document.querySelectorAll('main tbody tr.ant-table-row')].map((r) => r.querySelectorAll(':scope > td')[1]?.innerText.trim() ?? '')

const PAGE_ROWS = 10
const HAS_NEXT_PAGE = () => Boolean(document.querySelector('main .ant-pagination-next:not(.ant-pagination-disabled)'))

/** Whether the add may go ahead: a list that already fills a table page could put the new record on page 2, out of sight. Pure. */
export function masterListRoom(rowCount, hasNextPage) {
  return hasNextPage || rowCount >= PAGE_ROWS ? `the list already fills a table page (${rowCount} rows${hasNextPage ? ', more pages' : ''}), so a new record could land out of sight on page 2` : null
}

// shortcut: reads the first table page only; a list with a second page is refused (add) or fails (find, delete, cleanup), so a
// record on page 2 is never reported as gone. Add paging here if these lists grow past 10 rows.
async function openMaster(s, spec, { forAdd = false } = {}) {
  await s.goto(spec.path)
  await s.page.waitForSelector(ROW, { timeout: 30000 })
  await s.page.waitForTimeout(1500)
  const more = await s.page.evaluate(HAS_NEXT_PAGE)
  if (forAdd) {
    const full = masterListRoom((await masterNames(s)).length, more)
    if (full) throw new NotApplicable(`${spec.title}: ${full}`)
  } else if (more) throw new Error(`${spec.title}: the list has a second page, which this check does not read; look for the QA- record there by hand`)
}

const masterNames = (s) => s.page.evaluate(MASTER_NAMES)

/** Re-reads the list until `ready(names)` holds or `waitMs` passes; returns the last names read. */
async function waitForNames(s, ready, waitMs) {
  const deadline = Date.now() + waitMs
  let names = []
  do {
    names = await masterNames(s)
    if (ready(names)) return names
    await s.page.waitForTimeout(1000)
  } while (Date.now() < deadline)
  return names
}

async function clickRowIcon(s, name, labels) {
  const i = (await masterNames(s)).indexOf(name)
  if (i < 0) throw new Error(`"${name}" is not listed`)
  await s.page.locator(ROW).nth(i).locator(labels.map((l) => `td:last-child [aria-label="${l}"]`).join(', ')).first().click()
  await s.page.waitForTimeout(1200)
}

/** The names listed on the record's page now. */
export async function listMasterNames(s, kind) {
  await openMaster(s, MASTER_RECORDS[kind])
  return masterNames(s)
}

/** Adds the record through the Add dialog; returns the names listed afterwards. CHANGES DATA: delete it afterwards. */
export async function addMasterRecord(s, kind, name, { waitMs = 15000 } = {}) {
  const spec = MASTER_RECORDS[kind]
  await openMaster(s, spec, { forAdd: true })
  await s.page.locator('main button:has-text("Add")').first().click()
  await s.page.waitForTimeout(1200)
  const dialog = s.page.getByRole('dialog').last()
  await dialog.locator(spec.input).fill(name)
  await dialog.getByRole('button', { name: spec.save, exact: true }).click()
  return waitForNames(s, (n) => n.includes(name), waitMs)
}

/** Renames the record through its Edit dialog; returns the names listed afterwards. CHANGES DATA. */
export async function editMasterRecord(s, kind, name, newName, { waitMs = 15000 } = {}) {
  const spec = MASTER_RECORDS[kind]
  await openMaster(s, spec)
  await clickRowIcon(s, name, ['form', 'edit'])
  const dialog = s.page.getByRole('dialog').last()
  await dialog.locator(spec.input).fill(newName)
  await dialog.getByRole('button', { name: spec.update, exact: true }).click()
  return waitForNames(s, (n) => n.includes(newName) && !n.includes(name), waitMs)
}

/**
 * Deletes every listed record among `names` (bin icon, then the confirmation) and re-reads the list after a fresh page load. Only
 * QA- names are accepted. Returns the names it deleted; throws if one is still listed after.
 */
export async function deleteMasterRecords(s, kind, names) {
  for (const n of names) if (!String(n).startsWith('QA-')) throw new Error(`Refusing to delete "${n}": only QA- records may be deleted`)
  const spec = MASTER_RECORDS[kind]
  await openMaster(s, spec)
  const deleted = []
  for (const n of names) {
    if (!(await masterNames(s)).includes(n)) continue
    await clickRowIcon(s, n, ['delete'])
    await s.page.locator('.ant-popconfirm, .ant-popover, [role="dialog"], [role="alertdialog"]').getByRole('button', { name: /^(Yes|Delete|OK|Confirm)$/i }).last().click()
    await s.page.waitForTimeout(2500)
    deleted.push(n)
  }
  if (!deleted.length) return deleted
  const left = (await listMasterNames(s, kind)).filter((n) => deleted.includes(n))
  if (left.length) throw new Error(`${spec.title} "${left.join('", "')}" is still listed after delete`)
  return deleted
}

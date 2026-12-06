/** Master directory > Payment modes and NGOs (admin lists). */

/** Rows are cell arrays: [sl, name, description, "ON"|"OFF", actions]. */
export function parsePaymentModes(rows) {
  return rows.filter((c) => c[1]).map((c) => ({ name: c[1], on: c[3] === 'ON' }))
}

/** Active modes a customer can pick as payout: Cash is chosen by the executive, and the app labels Upi as UPI. */
export function customerFacingModes(modes) {
  return modes.filter((m) => m.on && m.name !== 'Cash').map((m) => (m.name.toLowerCase() === 'upi' ? 'UPI' : m.name))
}

/** Rows are cell arrays: [sl, name, mobile, email, area of service, "ON"|"OFF", actions]. */
export function parseNgos(rows) {
  return rows.filter((c) => c[1]).map((c) => ({ name: c[1], area: c[4], visible: c[5] === 'ON' }))
}

function TABLE_ROWS() {
  return [...document.querySelectorAll('main tbody tr')]
    .map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))
    .filter((c) => c.length > 2)
}

/** These lists are global (no city selector on the page), so no city is selected. */
export async function readTable(s, path) {
  await s.goto(path)
  await s.page.waitForSelector('main tbody tr.ant-table-row', { timeout: 30000 })
  await s.page.waitForTimeout(2000)
  return s.page.evaluate(TABLE_ROWS)
}

export async function readPaymentModes(s) {
  return customerFacingModes(parsePaymentModes(await readTable(s, '/master-directory/payment-modes/list-payment-modes')))
}

/** Names of the NGOs whose visibility is ON. */
export async function readNgos(s) {
  return parseNgos(await readTable(s, '/master-directory/NGOs')).filter((n) => n.visible).map((n) => n.name)
}

const MODES_PATH = '/master-directory/payment-modes/list-payment-modes'

/** Every payment mode with its switch as {name, on} (Cash and modes that are OFF included). Columns: Sl No., Payment mode, Description, Status, Actions. */
export async function readPaymentModeRows(s) {
  return parsePaymentModes(await readTable(s, MODES_PATH))
}

/**
 * The mode a journey may switch OFF and back: an active customer-facing mode (never Cash), preferring one that is not Donation, and only when at
 * least one other customer-facing mode stays ON (a customer must never be left with no way to be paid). Null when there is none.
 */
export function pickModeToToggle(modes) {
  const live = modes.filter((m) => m.on && m.name !== 'Cash')
  if (live.length < 2) return null
  return (live.find((m) => m.name.toLowerCase() !== 'donation') ?? live[0]).name
}

function CLICK_MODE_SWITCH(name) {
  const row = [...document.querySelectorAll('main tbody tr.ant-table-row')].find((r) => r.querySelectorAll('td')[1]?.innerText.trim() === name)
  const sw = row?.querySelector('button.ant-switch')
  if (!sw) return false
  sw.click()
  return true
}

/**
 * Switches one payment mode ON or OFF in the list and reads the list again: it throws unless the row now shows the wanted state.
 * Does nothing when the row already shows it (so a restore after a failed run is safe). A confirm popover or dialog is answered Yes/OK if one appears.
 */
export async function setPaymentMode(s, name, on) {
  if ((await readPaymentModeRows(s)).find((m) => m.name === name)?.on === on) return 'unchanged'
  if (!(await s.page.evaluate(CLICK_MODE_SWITCH, name))) throw new Error(`Payment mode "${name}" was not found in the list`)
  await s.page.waitForTimeout(1000)
  const confirm = s.page.locator('.ant-popconfirm, .ant-modal').getByRole('button', { name: /^(Yes|OK)$/ })
  if (await confirm.count()) await confirm.first().click() // not yet seen live for payment modes
  await s.page.waitForTimeout(2000)
  const now = (await readPaymentModeRows(s)).find((m) => m.name === name)?.on
  if (now !== on) throw new Error(`Payment mode "${name}" should be ${on ? 'ON' : 'OFF'} but the list shows ${now ? 'ON' : 'OFF'}`)
  return 'changed'
}

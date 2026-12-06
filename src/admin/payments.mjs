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

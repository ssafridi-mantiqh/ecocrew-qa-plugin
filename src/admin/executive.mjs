/** Master directory > Pickup executives: the add form. */

/** The validation messages the live form shows when SAVE is pressed with nothing filled in (seen 2026-12-02). */
export const REQUIRED_MESSAGES = [
  'Please enter name', 'Please enter phone no.', 'Please enter email', 'Please enter address', 'Please enter state',
  'Please enter Pincode', 'Please enter home city', 'Please enter valid upi id', 'Please select identity proof', 'Please enter password'
]

function FORM_ERRORS() {
  return [...document.querySelectorAll('.ant-form-item-explain-error, .ant-form-item-has-error .ant-form-item-explain')].map((e) => e.innerText.trim()).filter(Boolean)
}

/**
 * Opens the add-executive form and presses SAVE with every field empty: the form must refuse and say what is missing.
 * Creates nothing; if the page leaves the form something unexpected was saved, so it throws.
 */
export async function submitEmptyExecutiveForm(s) {
  await s.goto('/pickup-executives/add-pickExec')
  await s.page.waitForTimeout(3000)
  await s.page.getByRole('button', { name: 'SAVE' }).click()
  await s.page.waitForTimeout(1500)
  if (!s.page.url().includes('/add-pickExec')) throw new Error('Pressing SAVE on an empty form left the add form: a record may have been created, check the executive list')
  return [...new Set(await s.page.evaluate(FORM_ERRORS))]
}

/** A recognisable throwaway executive: QA- name and email, a 90000xxxxx mobile, a UPI-shaped id and a random password. */
export function makeExecutiveData(runId, { city }, rng = Math.random) {
  const tag = String(runId).split('-').pop()
  const digits = (n) => Array.from({ length: n }, () => Math.floor(rng() * 10)).join('')
  const pick = (chars, n) => Array.from({ length: n }, () => chars[Math.floor(rng() * chars.length)]).join('')
  return {
    name: `QA-${tag}-Executive`,
    mobile: `90000${digits(5)}`,
    email: `qa-${tag}@example.com`,
    address: 'QA test address, do not visit',
    state: 'Andhra Pradesh',
    pincode: '516001',
    homeCity: city,
    workingCity: city,
    upi: `qa${tag}@upi`,
    idProof: 'Adhaar card',
    // upper, lower and digit guaranteed, then random: never printed, only kept in memory for the login check
    password: `Qa${pick('ABCDEFGHJKLMNPQRSTUVWXYZ', 3)}${pick('abcdefghijkmnpqrstuvwxyz', 4)}${digits(5)}`
  }
}

/** Fills the add-executive form; presses SAVE only when options.save is true. */
export async function fillExecutiveForm(s, data, { save = false } = {}) {
  await s.goto('/pickup-executives/add-pickExec')
  await s.page.waitForTimeout(3000)
  const fields = { name: data.name, phone: data.mobile, email: data.email, address: data.address, state: data.state, pincode: data.pincode, city: data.homeCity, upiNumber: data.upi, pass: data.password }
  for (const [id, value] of Object.entries(fields)) await s.page.locator(`#pickup-executive_${id}`).fill(value)
  // Working City is a disabled field that mirrors the city chosen in the header: check it, never create in the wrong city
  const shown = (await s.page.locator('.ant-select', { has: s.page.locator('#pickup-executive_cityId') }).first().innerText()).trim()
  if (shown !== data.workingCity) throw new Error(`Working City shows "${shown}" but "${data.workingCity}" was expected (select the city in the header first)`)
  await s.page.locator('.ant-select', { has: s.page.locator('#pickup-executive_idProofName') }).first().click()
  await s.page.locator(`.ant-select-item-option[title="${data.idProof}"]`).first().click()
  if (save) {
    await s.page.getByRole('button', { name: 'SAVE' }).click()
    await s.page.waitForTimeout(3000)
  }
}

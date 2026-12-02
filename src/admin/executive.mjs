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

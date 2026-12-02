/** Generic add-form check: press SAVE with every field empty and read the validation messages. Creates nothing. */

function REQUIRED_COUNT() { return document.querySelectorAll('main .ant-form-item-required').length }
function FORM_ERRORS() {
  return [...document.querySelectorAll('.ant-form-item-explain-error, .ant-form-item-has-error .ant-form-item-explain')].map((e) => e.innerText.trim()).filter(Boolean)
}

/**
 * Opens the form at `path` and presses its save button with nothing filled in. Refuses forms without required fields
 * (an empty save could then create a blank record) and throws if the page leaves the form after the press.
 */
export async function submitEmptyForm(s, { path, saveLabel = 'SAVE' }) {
  await s.goto(path)
  await s.page.waitForTimeout(3000)
  if ((await s.page.evaluate(REQUIRED_COUNT)) < 1) throw new Error(`${path} has no required fields, so pressing ${saveLabel} empty could create a record: not pressed`)
  await s.page.getByRole('button', { name: saveLabel }).click()
  await s.page.waitForTimeout(1500)
  if (!s.page.url().includes(path)) throw new Error(`Pressing ${saveLabel} on the empty form at ${path} left the form: a record may have been created, check the list`)
  return [...new Set(await s.page.evaluate(FORM_ERRORS))]
}

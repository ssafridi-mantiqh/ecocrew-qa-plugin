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

const DIALOG = '[role="dialog"], .ant-modal-content, .ant-drawer-content'

function DIALOG_REQUIRED_COUNT() {
  const d = document.querySelector('[role="dialog"], .ant-modal-content, .ant-drawer-content')
  return d ? d.querySelectorAll('.ant-form-item-required').length : 0
}
function DIALOG_ERRORS() {
  const d = document.querySelector('[role="dialog"], .ant-modal-content, .ant-drawer-content')
  return d ? [...d.querySelectorAll('.ant-form-item-explain-error')].map((e) => e.innerText.trim()).filter(Boolean) : []
}
function DIALOG_OPEN() { return !!document.querySelector('[role="dialog"], .ant-modal-content, .ant-drawer-content') }

/**
 * Opens the page, clicks the Add button (`openLabel`), and presses the dialog's save button with nothing filled in. Refuses dialogs without
 * required fields (an empty save could create a blank record) and throws if the dialog closes after the press. The dialog is closed afterwards.
 */
export async function submitEmptyDialog(s, { path, openLabel, saveLabel = 'SAVE' }) {
  await s.goto(path)
  await s.page.waitForTimeout(5000)
  const add = s.page.locator(`main button:has-text("${openLabel}")`)
  if ((await add.count()) < 1) throw new Error(`No "${openLabel}" button on ${path}`)
  await add.first().click()
  await s.page.waitForTimeout(2000)
  if ((await s.page.evaluate(DIALOG_REQUIRED_COUNT)) < 1) {
    await s.page.keyboard.press('Escape')
    throw new Error(`The "${openLabel}" dialog on ${path} has no required fields, so pressing ${saveLabel} empty could create a record: not pressed`)
  }
  await s.page.locator(DIALOG).getByRole('button', { name: saveLabel }).click()
  await s.page.waitForTimeout(1500)
  if (!(await s.page.evaluate(DIALOG_OPEN))) throw new Error(`The "${openLabel}" dialog on ${path} closed after ${saveLabel} on an empty form: a record may have been created, check the list`)
  const messages = [...new Set(await s.page.evaluate(DIALOG_ERRORS))]
  await s.page.keyboard.press('Escape')
  await s.page.waitForTimeout(800)
  return messages
}

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { submitEmptyForm } from '../src/admin/forms.mjs'

function fakeForm({ required = 3, afterSavePath = null, errors = ['Please enter name', 'Please enter name', 'Please enter phone'], path = '/warehouse-and-manager/manager-add-edit' } = {}) {
  const log = []
  let saved = false
  const s = {
    goto: async (p) => log.push(`goto:${p}`),
    page: {
      waitForTimeout: async () => {}, waitForSelector: async () => {},
      url: () => `https://x${saved && afterSavePath ? afterSavePath : path}`,
      getByRole: (_r, { name }) => ({ click: async () => { log.push(`click:${name}`); saved = true } }),
      evaluate: async (fn) => (fn.name === 'REQUIRED_COUNT' ? required : fn.name === 'FORM_ERRORS' ? errors : null)
    }
  }
  return { s, log }
}

test('submitEmptyForm opens the form, presses the save button with nothing filled and returns each validation message once', async () => {
  const { s, log } = fakeForm()
  const out = await submitEmptyForm(s, { path: '/warehouse-and-manager/manager-add-edit' })
  assert.deepEqual(out, ['Please enter name', 'Please enter phone'])
  assert.deepEqual(log, ['goto:/warehouse-and-manager/manager-add-edit', 'click:SAVE'])
})

test('submitEmptyForm uses the given button label', async () => {
  const { s, log } = fakeForm({ path: '/create-NGO' })
  await submitEmptyForm(s, { path: '/create-NGO', saveLabel: 'Create' })
  assert.ok(log.includes('click:Create'))
})

test('submitEmptyForm refuses a form with no required fields and never presses save (it could create a blank record)', async () => {
  const { s, log } = fakeForm({ required: 0 })
  await assert.rejects(submitEmptyForm(s, { path: '/x' }), /no required fields.*could create/i)
  assert.ok(!log.some((l) => l.startsWith('click')))
})

test('submitEmptyForm fails loudly when pressing save left the form: a record may have been created', async () => {
  const { s } = fakeForm({ afterSavePath: '/warehouse-and-manager/list' })
  await assert.rejects(submitEmptyForm(s, { path: '/warehouse-and-manager/manager-add-edit' }), /left the form.*may have been created/i)
})

import { submitEmptyDialog } from '../src/admin/forms.mjs'

function fakeDialogPage({ required = 3, closesOnSave = false, errors = ['Please enter name', 'Please enter name', 'Please enter x'], hasAdd = true } = {}) {
  const log = []
  let open = false
  const page = {
    waitForTimeout: async () => {},
    locator: (sel) => ({
      count: async () => (hasAdd || !/Add/.test(sel) ? 1 : 0),
      first() { return this },
      click: async () => { log.push(`click:${sel}`); if (/Add|Create/.test(sel) && !/dialog/.test(sel)) open = true },
      getByRole: (_r, { name }) => ({ click: async () => { log.push(`dialog-button:${name}`); if (/SAVE|Save|Create/.test(name) && closesOnSave) open = false }, count: async () => 1 })
    }),
    keyboard: { press: async (k) => log.push(`key:${k}`) },
    evaluate: async (fn) => (fn.name === 'DIALOG_REQUIRED_COUNT' ? required : fn.name === 'DIALOG_ERRORS' ? errors : fn.name === 'DIALOG_OPEN' ? open : null)
  }
  return { s: { goto: async (p) => log.push(`goto:${p}`), page }, log }
}

test('submitEmptyDialog opens the Add dialog, presses its save button with nothing filled, returns each message once and closes it', async () => {
  const { s, log } = fakeDialogPage()
  const out = await submitEmptyDialog(s, { path: '/master-directory/city', openLabel: 'Add City' })
  assert.deepEqual(out, ['Please enter name', 'Please enter x'])
  assert.ok(log.includes('dialog-button:SAVE') || log.some((l) => /dialog-button:.*Save/i.test(l)))
  assert.ok(log.includes('key:Escape'))
})

test('submitEmptyDialog uses the given save label', async () => {
  const { s, log } = fakeDialogPage()
  await submitEmptyDialog(s, { path: '/x', openLabel: 'Create new expense', saveLabel: 'Create' })
  assert.ok(log.includes('dialog-button:Create'))
})

test('submitEmptyDialog refuses a dialog without required fields and never presses save', async () => {
  const { s, log } = fakeDialogPage({ required: 0 })
  await assert.rejects(submitEmptyDialog(s, { path: '/x', openLabel: 'Add' }), /no required fields.*could create/i)
  assert.ok(!log.some((l) => l.startsWith('dialog-button')))
})

test('submitEmptyDialog fails loudly when the dialog closed after save: a record may have been created', async () => {
  const { s } = fakeDialogPage({ closesOnSave: true })
  await assert.rejects(submitEmptyDialog(s, { path: '/x', openLabel: 'Add' }), /closed after.*may have been created/i)
})

test('submitEmptyDialog fails when the page has no such Add button', async () => {
  const { s } = fakeDialogPage({ hasAdd: false })
  await assert.rejects(submitEmptyDialog(s, { path: '/x', openLabel: 'Add' }), /No "Add" button/)
})

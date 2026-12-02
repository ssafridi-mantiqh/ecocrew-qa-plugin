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

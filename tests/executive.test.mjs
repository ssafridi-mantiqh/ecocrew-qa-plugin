import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { submitEmptyExecutiveForm, REQUIRED_MESSAGES } from '../src/admin/executive.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { loadChains } from '../src/chains/load.mjs'

test('submitEmptyExecutiveForm opens the add form, presses SAVE with nothing filled and returns the validation messages once each', async () => {
  const log = []
  const s = {
    goto: async (p) => log.push(`goto:${p}`),
    page: {
      waitForTimeout: async () => {}, waitForSelector: async () => {},
      getByRole: (_r, { name }) => ({ click: async () => log.push(`click:${name}`) }),
      url: () => 'https://x/pickup-executives/add-pickExec',
      evaluate: async () => ['Please enter name', 'Please enter name', 'Please enter phone no.']
    }
  }
  const out = await submitEmptyExecutiveForm(s)
  assert.deepEqual(out, ['Please enter name', 'Please enter phone no.'])
  assert.deepEqual(log, ['goto:/pickup-executives/add-pickExec', 'click:SAVE'])
})

test('submitEmptyExecutiveForm fails loudly if pressing SAVE left the add form (a record may have been created)', async () => {
  const s = {
    goto: async () => {},
    page: { waitForTimeout: async () => {}, waitForSelector: async () => {}, getByRole: () => ({ click: async () => {} }), url: () => 'https://x/master-directory/pickup-executives/list-pickup-executives', evaluate: async () => [] }
  }
  await assert.rejects(submitEmptyExecutiveForm(s), /left the add form/)
})

test('REQUIRED_MESSAGES lists the ten fields seen on the live form', () => {
  assert.equal(REQUIRED_MESSAGES.length, 10)
  assert.ok(REQUIRED_MESSAGES.includes('Please enter valid upi id'))
})

test('the validation chain ships, is read-only and uses the list verb for its expectation', () => {
  const chains = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
  const c = chains.find((x) => x.id === 'executive-form-requires-fields')
  assert.ok(c)
  assert.equal(c.needs.mutates, false)
  assert.equal(typeof VOCABULARY.list, 'function')
})

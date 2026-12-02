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

import { fillExecutiveForm, makeExecutiveData } from '../src/admin/executive.mjs'

test('makeExecutiveData builds a recognisable QA executive: QA- name, example.com email, 10-digit 90000 mobile, UPI-shaped id, random password', () => {
  const rng = (() => { let i = 0; return () => [0.1, 0.5, 0.9, 0.3, 0.7, 0.2, 0.4, 0.6, 0.8, 0.15, 0.25, 0.35][i++ % 12] })()
  const d = makeExecutiveData('run-20261202-ab12cd', { city: 'Kadapa' }, rng)
  assert.equal(d.name, 'QA-ab12cd-Executive')
  assert.match(d.mobile, /^90000\d{5}$/)
  assert.equal(d.email, 'qa-ab12cd@example.com')
  assert.match(d.upi, /^qa\w*@upi$/)
  assert.ok(d.password.length >= 12 && /[A-Z]/.test(d.password) && /\d/.test(d.password))
  assert.equal(d.workingCity, 'Kadapa')
  assert.equal(d.idProof, 'Adhaar card')
})

function fakeFormPage(workingCity = 'Kadapa') {
  const log = []
  const loc = (sel) => ({
    fill: async (v) => log.push(`fill:${sel}=${v}`),
    click: async () => log.push(`click:${sel}`),
    first: () => loc(sel),
    innerText: async () => workingCity,
    waitFor: async () => {}
  })
  const page = {
    locator: (sel, opts) => loc(opts?.has ? `${sel}[has]` : sel),
    getByRole: (_r, { name }) => ({ click: async () => log.push(`button:${name}`) }),
    waitForTimeout: async () => {}, url: () => 'https://x/pickup-executives/add-pickExec'
  }
  return { s: { goto: async (p) => log.push(`goto:${p}`), page }, log }
}
const DATA = { name: 'QA-x-Executive', mobile: '9000012345', email: 'qa-x@example.com', address: '1 Test Road', house: '12', state: 'Andhra Pradesh', pincode: '516269', homeCity: 'Kadapa', workingCity: 'Kadapa', upi: 'qax@upi', idProof: 'Adhaar card', password: 'Passw0rdPassw0rd' }

test('fillExecutiveForm fills every field and picks the ID proof, and does not press SAVE unless asked', async () => {
  const { s, log } = fakeFormPage()
  await fillExecutiveForm(s, DATA, { save: false })
  for (const id of ['name', 'phone', 'email', 'address', 'state', 'pincode', 'city', 'upiNumber', 'pass']) assert.ok(log.some((l) => l.startsWith(`fill:#pickup-executive_${id}=`)), id)
  assert.ok(log.some((l) => /click:.*Adhaar card/.test(l)))
  assert.ok(!log.some((l) => /click:.*Kadapa/.test(l)), 'the working city is a disabled field and must not be clicked')
  assert.ok(!log.includes('button:SAVE'))
})

test('fillExecutiveForm presses SAVE after the fields when save is true', async () => {
  const { s, log } = fakeFormPage()
  await fillExecutiveForm(s, DATA, { save: true })
  assert.equal(log.at(-1), 'button:SAVE')
})

test('fillExecutiveForm refuses to continue when the form shows another working city, and never saves', async () => {
  const { s, log } = fakeFormPage('Pune')
  await assert.rejects(fillExecutiveForm(s, DATA, { save: true }), /Working City shows "Pune" but "Kadapa" was expected/)
  assert.ok(!log.includes('button:SAVE'))
})

import { findExecutive, blockExecutive } from '../src/admin/executive.mjs'
import { runChains } from '../src/chains/run.mjs'
import { loadConfig } from '../src/config.mjs'
import { createRunState } from '../src/state.mjs'

function listSession(rows) {
  const clicked = []
  let pageNo = 0
  const s = {
    goto: async () => {}, ensureCity: async () => {},
    page: {
      waitForSelector: async () => {}, waitForTimeout: async () => {},
      getByRole: (_r, o) => ({ click: async () => clicked.push(String(o.name)), count: async () => 1, first() { return this } }),
      evaluate: async (fn, arg) => {
        if (fn.name === 'CLICK_NEXT') { if (pageNo < rows.length - 1) { pageNo++; return true } return false }
        if (fn.name === 'EXECUTIVE_ROWS') return rows[pageNo]
        if (fn.name === 'CLICK_ROW_BUTTON') { clicked.push(`row:${arg.mobile}:${arg.button}`); return rows.flat().some((r) => r[2] === arg.mobile) }
        return null
      }
    }
  }
  return { s, clicked }
}
const ROWS = [[['1', 'sameer', '9876543210', 'a@b', 'Active', 'ON', 'ON', 'View Block']], [['2', 'QA-x-Executive', '9000012345', 'q@example.com', 'Active', 'ON', 'ON', 'View Block']]]

test('findExecutive looks through every page of the list and returns name, mobile and status', async () => {
  const { s } = listSession(ROWS)
  assert.deepEqual(await findExecutive(s, '9000012345'), { name: 'QA-x-Executive', mobile: '9000012345', status: 'Active' })
})

test('findExecutive returns null when no row has that mobile', async () => {
  const { s } = listSession(ROWS)
  assert.equal(await findExecutive(s, '9111111111'), null)
})

test('blockExecutive presses Block on the row with that mobile and confirms if asked; it fails when the row is missing', async () => {
  const { s, clicked } = listSession(ROWS)
  await blockExecutive(s, '9000012345')
  assert.ok(clicked.includes('row:9000012345:Block'))
  await assert.rejects(blockExecutive(listSession(ROWS).s, '9111111111'), /No executive with mobile 9111111111/)
})

test('a chain with a leaves note records it as left behind even when everything passed', async () => {
  const config = loadConfig(undefined, {}); config.city.name = 'Kadapa'
  const ctx = { config, state: createRunState(config), sessions: { superAdmin: { ensureCity: async () => {} } }, secrets: [], env: {}, runDir: '/tmp/x', log: () => {}, confirm: async () => true }
  const chain = { id: 'ex', title: 'Ex', connects: ['executives'], needs: { personas: ['superAdmin'], mutates: true }, leaves: 'a blocked QA- executive (executives cannot be deleted)',
    steps: [{ admin: 'superAdmin', do: 'go' }], cleanup: [{ admin: 'superAdmin', do: 'go', how: 'Block it' }] }
  await runChains(ctx, [chain], { go: async () => 1 })
  assert.equal(ctx.state.leftovers.length, 1)
  assert.match(ctx.state.leftovers[0].how, /cannot be deleted/)
})

test('the create chain ships: it changes data, cleans up by blocking, and says the blocked record stays', () => {
  const c = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY).find((x) => x.id === 'new-executive-to-login')
  assert.equal(c.needs.mutates, true)
  assert.ok(c.leaves)
  assert.equal(c.cleanup[0].do, 'block-created-executive')
})

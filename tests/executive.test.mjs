import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { submitEmptyExecutiveForm, REQUIRED_MESSAGES, judgeExecutiveRow } from '../src/admin/executive.mjs'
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

function fakeFormPage(workingCity = 'Kadapa', { leavesFormAfterSave = true } = {}) {
  const log = []
  let saved = false
  const loc = (sel) => ({
    fill: async (v) => log.push(`fill:${sel}=${v}`),
    click: async () => log.push(`click:${sel}`),
    first: () => loc(sel),
    innerText: async () => workingCity,
    waitFor: async () => {}
  })
  const page = {
    locator: (sel, opts) => (sel === 'input[type=file]' ? { nth: () => ({ setInputFiles: async (f) => log.push(`upload:${f}`) }) } : loc(opts?.has ? `${sel}[has]` : sel)),
    getByRole: (_r, { name }) => ({ click: async () => { log.push(`button:${name}`); if (name === 'SAVE') saved = true } }),
    waitForTimeout: async (ms) => { log.push(`wait:${ms}`) },
    url: () => (saved && leavesFormAfterSave ? 'https://x/master-directory/pickup-executives/list-pickup-executives' : 'https://x/pickup-executives/add-pickExec')
  }
  return { s: { goto: async (p) => log.push(`goto:${p}`), page }, log }
}
const DATA = { name: 'QA-x-Executive', mobile: '9000012345', email: 'qa-x@example.com', address: '1 Test Road', house: '12', state: 'Andhra Pradesh', pincode: '516269', homeCity: 'Kadapa', workingCity: 'Kadapa', upi: 'qax@upi', idProof: 'Adhaar card', password: 'Passw0rdPassw0rd' }

test('fillExecutiveForm fills every field and picks the ID proof, and does not press SAVE unless asked', async () => {
  const { s, log } = fakeFormPage()
  await fillExecutiveForm(s, DATA, { save: false, idFile: '/tmp/id.png' })
  for (const id of ['name', 'phone', 'email', 'address', 'state', 'pincode', 'city', 'upiNumber', 'pass']) assert.ok(log.some((l) => l.startsWith(`fill:#pickup-executive_${id}=`)), id)
  assert.ok(log.some((l) => /click:.*Adhaar card/.test(l)))
  assert.ok(!log.some((l) => /click:.*Kadapa/.test(l)), 'the working city is a disabled field and must not be clicked')
  assert.ok(!log.includes('button:SAVE'))
})

test('fillExecutiveForm presses SAVE after the fields when save is true', async () => {
  const { s, log } = fakeFormPage()
  await fillExecutiveForm(s, DATA, { save: true, idFile: '/tmp/id.png' })
  assert.equal(log.at(-1), 'button:SAVE')
})

test('fillExecutiveForm refuses to continue when the form shows another working city, and never saves', async () => {
  const { s, log } = fakeFormPage('Pune')
  await assert.rejects(fillExecutiveForm(s, DATA, { save: true, idFile: '/tmp/id.png' }), /Working City shows "Pune" but "Kadapa" was expected/)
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
      locator: (sel) => ({ getByRole: (_r, o) => ({ click: async () => clicked.push(`${sel}>${o.name}`), waitFor: async () => {} }) }),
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
const ROWS = [[['1', 'sameer', '9000000002', 'a@b', 'Active', 'ON', 'ON', 'View Block']], [['2', 'QA-x-Executive', '9000012345', 'q@example.com', 'Active', 'ON', 'ON', 'View Block']]]

test('findExecutive looks through every page of the list and returns name, mobile and status', async () => {
  const { s } = listSession(ROWS)
  assert.deepEqual(await findExecutive(s, '9000012345'), { name: 'QA-x-Executive', mobile: '9000012345', email: 'q@example.com', status: 'Active', actions: 'View Block' })
})

test('findExecutive returns null when no row has that mobile', async () => {
  const { s } = listSession(ROWS)
  assert.equal(await findExecutive(s, '9111111111'), null)
})

test('blockExecutive presses Block on the row with that mobile and confirms if asked; it fails when the row is missing', async () => {
  const { s, clicked } = listSession(ROWS)
  await blockExecutive(s, '9000012345')
  assert.ok(clicked.includes('row:9000012345:Block'))
  assert.ok(clicked.includes('.ant-popconfirm>Yes'), 'the Are-you-sure popover must be confirmed with Yes, not the row Block button')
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

test('fillExecutiveForm attaches the ID proof file before SAVE (without it the form silently does nothing)', async () => {
  const { s, log } = fakeFormPage()
  await fillExecutiveForm(s, DATA, { save: true, idFile: '/tmp/id.png' })
  assert.ok(log.indexOf('upload:/tmp/id.png') >= 0 && log.indexOf('upload:/tmp/id.png') < log.indexOf('button:SAVE'))
})

test('fillExecutiveForm throws when SAVE leaves the form open: the executive was not created', async () => {
  const { s } = fakeFormPage('Kadapa', { leavesFormAfterSave: false })
  await assert.rejects(fillExecutiveForm(s, DATA, { save: true, idFile: '/tmp/id.png', saveWaitMs: 50 }), /did not save/)
})

test('fillExecutiveForm refuses to save without an ID proof file', async () => {
  const { s, log } = fakeFormPage()
  await assert.rejects(fillExecutiveForm(s, DATA, { save: true }), /ID proof file/)
  assert.ok(!log.includes('button:SAVE'))
})

import { writeTinyPng } from '../src/admin/executive.mjs'
import { existsSync as exists, readFileSync as read } from 'node:fs'

test('writeTinyPng writes a valid PNG into a temp folder and returns its path', () => {
  const p = writeTinyPng()
  assert.ok(exists(p) && p.endsWith('.png'))
  assert.equal(read(p).subarray(1, 4).toString(), 'PNG')
})

test('fillExecutiveForm waits for the attached file to register before pressing SAVE', async () => {
  const { s, log } = fakeFormPage()
  await fillExecutiveForm(s, DATA, { save: true, idFile: '/tmp/id.png' })
  const between = log.slice(log.indexOf('upload:/tmp/id.png'), log.indexOf('button:SAVE'))
  const waited = between.filter((l) => l.startsWith('wait:')).reduce((sum, l) => sum + Number(l.slice(5)), 0)
  assert.ok(waited >= 1500, `only waited ${waited} ms after the upload`)
})

const ENTERED = { name: 'QA-x-Executive', mobile: '9000012345', email: 'q@example.com' }
const ROW = { name: 'QA-x-Executive', mobile: '9000012345', email: 'q@example.com', status: 'Active', actions: 'View Block' }

test('judgeExecutiveRow: no problems when the list shows what was typed; each difference is named; a missing row is one problem', () => {
  assert.deepEqual(judgeExecutiveRow(ENTERED, ROW), [])
  assert.deepEqual(judgeExecutiveRow(ENTERED, { ...ROW, email: 'Q@Example.com' }), []) // email case is not a difference
  assert.deepEqual(judgeExecutiveRow(ENTERED, null), ['The new executive is not in the list'])
  const bad = judgeExecutiveRow(ENTERED, { ...ROW, name: 'other', email: 'x@y.z', status: ' ' })
  assert.equal(bad.length, 3)
  assert.match(bad.join(';'), /Executive name: entered "QA-x-Executive", the list shows "other"/)
  assert.match(bad.join(';'), /Email: entered q@example.com, the list shows x@y\.z/)
  assert.match(bad.join(';'), /no status/)
})

test('the executive verbs: row check, state text, and Block pressed once even when it runs twice (step, then cleanup)', async () => {
  const { s, clicked } = listSession(ROWS)
  const ctx = { transient: { executive: { ...ENTERED } } }
  const call = (verb) => VOCABULARY[verb](ctx, {}, { session: s })
  assert.deepEqual(await call('check-created-executive-row'), [])
  assert.deepEqual(await call('read-created-executive-state'), ['Active | View Block'])
  assert.deepEqual(await call('block-created-executive'), ['blocked'])
  assert.deepEqual(await call('block-created-executive'), ['already blocked'])
  assert.equal(clicked.filter((c) => c === 'row:9000012345:Block').length, 1)
  assert.deepEqual(await VOCABULARY['block-created-executive']({}, {}, { session: s }), ['nothing to block'])
})

test('executive-block-changes-list-state ships as a web-only journey that cleans up by blocking and compares before and after', () => {
  const c = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY).find((x) => x.id === 'executive-block-changes-list-state')
  assert.equal(c.kind, 'journey')
  assert.equal(c.needs.mutates, true)
  assert.equal(c.needs.phone, undefined)
  assert.ok(c.leaves)
  assert.equal(c.cleanup[0].do, 'block-created-executive')
  assert.deepEqual(c.steps.filter((x) => x.expect).map((x) => x.expect), ['same-items', 'empty', 'differs'])
})

async function runJourney(overrides) {
  const config = loadConfig(undefined, {}); config.city.name = 'Kadapa'
  const ctx = { config, state: createRunState(config), sessions: { superAdmin: { ensureCity: async () => {} } }, secrets: [], env: {}, runDir: '/tmp/x', log: () => {}, confirm: async () => true }
  const chain = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY).find((x) => x.id === 'executive-block-changes-list-state')
  const calls = []
  const vocab = {
    'create-executive': async () => { calls.push('create'); return ['QA-x-Executive'] },
    'find-created-executive': async () => ['QA-x-Executive'],
    'check-created-executive-row': async () => [],
    'read-created-executive-state': async () => ['Active | View Block'],
    'block-created-executive': async () => { calls.push('block'); return ['blocked'] },
    ...overrides
  }
  await runChains(ctx, [chain], vocab)
  return { steps: ctx.state.steps, calls }
}

test('the executive journey passes when Block changes the row, and the cleanup block still runs', async () => {
  let reads = 0
  const { steps, calls } = await runJourney({ 'read-created-executive-state': async () => [reads++ === 0 ? 'Active | View Block' : 'Blocked | View Unblock'] })
  assert.ok(steps.every((s) => s.status === 'pass'), JSON.stringify(steps.map((s) => [s.id, s.status])))
  assert.deepEqual(calls, ['create', 'block', 'block'])
})

test('the executive journey fails with a clear reason when Block changes nothing, or the list shows other data; cleanup still runs', async () => {
  const same = await runJourney({})
  const failed = same.steps.find((s) => s.status === 'fail')
  assert.match(failed.detail, /Pressing Block did not change the executive's row/)
  assert.equal(same.calls.at(-1), 'block')
  const wrong = await runJourney({ 'check-created-executive-row': async () => ['Email: entered a@b.c, the list shows x@y.z'] })
  assert.match(wrong.steps.find((s) => s.status === 'fail').detail, /does not show what was typed.*Email: entered a@b\.c/s)
})

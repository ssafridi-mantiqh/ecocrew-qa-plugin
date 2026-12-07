import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { runInterview, saveConfig, parseSetupArgs, SETUP_FLAGS } from '../src/interview.mjs'
import { loadConfig } from '../src/config.mjs'

const existing = () => {
  const c = loadConfig(undefined, {})
  c.city.name = 'Kadapa'
  c.customer.mobile = '9000000001'
  c.personas.superAdmin.email = 'superadmin@example.com'
  c.personas.subAdmin = { email: 'subadmin@example.com', role: 'Rayachoti-admin' }
  return c
}

/** Scripted ask: answers by question order, blank by default; records the questions it was given. */
const scripted = (answers = []) => {
  const asked = []
  const ask = async (question, def) => {
    asked.push({ question, def })
    const a = answers[asked.length - 1]
    return a === undefined ? '' : a
  }
  return { ask, asked }
}

test('runInterview asks exactly the fourteen questions in order', async () => {
  const { ask, asked } = scripted()
  await runInterview({ ask, existing: existing(), yes: false })
  assert.equal(asked.length, 14)
  const topics = ['admin URL', 'API base', 'User App server', 'Test as', 'City', 'Customer mobile', 'executive mobile', 'manager mobile', 'Device serial', 'edge cases', 'Customer payout', 'Executive payment', 'Weight', 'Slot']
  topics.forEach((t, i) => assert.match(asked[i].question, new RegExp(t, 'i'), `question ${i + 1} should mention "${t}": ${asked[i].question}`))
})

test('blank answers keep the existing value', async () => {
  const { ask } = scripted()
  const c = await runInterview({ ask, existing: existing(), yes: false })
  assert.deepEqual(c, existing())
})

test('answers replace values and are normalised', async () => {
  const { ask } = scripted(['', '', '', 'super', 'Belagavi', '9999999999', '', '', 'SERIAL1', 'yes', 'UPI', 'upi', '7.5', 'morning'])
  const c = await runInterview({ ask, existing: existing(), yes: false })
  assert.equal(c.personas.subAdmin, null)
  assert.equal(c.city.name, 'Belagavi')
  assert.equal(c.customer.mobile, '9999999999')
  assert.equal(c.device.serial, 'SERIAL1')
  assert.equal(c.run.edgeCases, true)
  assert.equal(c.run.customerPayout, 'UPI')
  assert.equal(c.run.executivePayment, 'UPI')
  assert.equal(c.run.weightKg, 7.5)
  assert.equal(c.run.slot, 'Morning')
})

test("a 'sub <role>' answer keeps the sub-admin email and sets the role", async () => {
  const { ask } = scripted(['', '', '', 'sub Franchise City Admin'])
  const c = await runInterview({ ask, existing: existing(), yes: false })
  assert.deepEqual(c.personas.subAdmin, { email: 'subadmin@example.com', role: 'Franchise City Admin' })
})

test('missing emails are asked as follow-up questions only when they are blank', async () => {
  const base = existing()
  base.personas.superAdmin.email = ''
  base.personas.subAdmin.email = ''
  const { ask, asked } = scripted()
  const answers = { 'Super admin email': 'a@x.in', 'Sub-admin email': 's@x.in' }
  const wrapped = async (q, d) => { const r = await ask(q, d); return answers[Object.keys(answers).find((k) => q.includes(k))] ?? r }
  const c = await runInterview({ ask: wrapped, existing: base, yes: false })
  assert.equal(c.personas.superAdmin.email, 'a@x.in')
  assert.equal(c.personas.subAdmin.email, 's@x.in')
  assert.equal(asked.length, 16)
})

test('yes:true asks nothing and returns the defaults merged over existing', async () => {
  const { ask, asked } = scripted()
  const c = await runInterview({ ask, existing: existing(), yes: true })
  assert.equal(asked.length, 0)
  assert.deepEqual(c, existing())
  const fresh = await runInterview({ ask, existing: null, yes: true })
  assert.equal(fresh.run.slot, 'Evening')
})

test("an answer of 'Cash' for customer payout is re-asked once with the text 'Donation or UPI'", async () => {
  const { ask, asked } = scripted(['', '', '', '', '', '', '', '', '', '', 'Cash', 'Donation'])
  const c = await runInterview({ ask, existing: existing(), yes: false })
  assert.equal(c.run.customerPayout, 'Donation')
  const reask = asked.filter((a) => /Customer payout/i.test(a.question))
  assert.equal(reask.length, 2)
  assert.match(reask[1].question, /Donation or UPI/)
})

test('a second invalid customer payout answer is an error', async () => {
  const { ask } = scripted(['', '', '', '', '', '', '', '', '', '', 'Cash', 'Cash'])
  await assert.rejects(runInterview({ ask, existing: existing(), yes: false }), /Donation or UPI/)
})

test('saveConfig output contains no password or OTP value and loads back identically', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-int-'))
  const path = join(dir, 'ecocrew.qa.config.json')
  saveConfig(path, existing())
  const text = readFileSync(path, 'utf8')
  assert.ok(!/password|otp|token/i.test(text), text)
  assert.deepEqual(loadConfig(path, {}), existing())
})

test("the weight question accepts 'random' and the material question is not asked (random is the default)", async () => {
  const answers = []
  const ask = async (q, def) => { answers.push(q); return q.startsWith('Weight') ? 'random' : '' }
  const c = await runInterview({ ask, existing: existing(), yes: false })
  assert.equal(c.run.weightKg, 'random')
  assert.ok(!answers.some((q) => /^Material/.test(q)))
})

import { runWebInterview } from '../src/interview.mjs'

test('web interview asks for a URL, an environment name, the super admin email, another login and a city only', async () => {
  const { ask, asked } = scripted(['https://uat.x.in/', 'uat', 'boss@x.in', 'accountsAdmin=acc@x.in', ''])
  const c = await runWebInterview({ ask, existing: null })
  assert.equal(asked.length, 5)
  assert.equal(c.env.adminUrl, 'https://uat.x.in')
  assert.equal(c.env.apiBase, '')
  assert.deepEqual(c.environments.uat, { adminUrl: 'https://uat.x.in' })
  assert.equal(c.personas.superAdmin.email, 'boss@x.in')
  assert.equal(c.personas.accountsAdmin.email, 'acc@x.in')
  assert.equal(c.city.name, '')
})

test('web interview rejects a malformed extra login', async () => {
  await assert.rejects(() => runWebInterview({ ask: scripted(['', '', 'a@x.in', 'oops', '']).ask, existing: null }), /name=email/)
})

test('parseSetupArgs builds the web config from flags without asking anything', () => {
  const { config, warnings } = parseSetupArgs(['init', '--profile', 'web', '--url', 'https://admin.sandbox.example.in/', '--env', 'sandbox', '--email', 'qa@example.com', '--login', 'subAdmin=sub@example.com', '--city', 'Kadapa'], loadConfig(undefined, {}))
  assert.equal(config.env.adminUrl, 'https://admin.sandbox.example.in')
  assert.equal(config.env.apiBase, '')
  assert.deepEqual(config.environments.sandbox, { adminUrl: 'https://admin.sandbox.example.in' })
  assert.equal(config.personas.superAdmin.email, 'qa@example.com')
  assert.equal(config.personas.subAdmin.email, 'sub@example.com')
  assert.equal(config.city.name, 'Kadapa')
  assert.deepEqual(warnings, [])
})

test('parseSetupArgs keeps existing values for flags not given', () => {
  const { config } = parseSetupArgs(['init', '--city', 'Tirupati'], existing())
  assert.equal(config.personas.superAdmin.email, 'superadmin@example.com')
  assert.equal(config.city.name, 'Tirupati')
})

test('parseSetupArgs warns when the URL looks like production, whatever --env calls it', () => {
  const { warnings } = parseSetupArgs(['init', '--url', 'https://ecocrew-admin.example.in', '--env', 'sit'], loadConfig(undefined, {}))
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /looks like production/)
})

test('parseSetupArgs rejects a --login that is not name=email', () => {
  assert.throws(() => parseSetupArgs(['init', '--url', 'https://a.sandbox.in', '--login', 'nobody'], loadConfig(undefined, {})), /name=email/)
})

test('SETUP_FLAGS lists the flags setup understands', () => {
  assert.deepEqual(SETUP_FLAGS, ['--url', '--env', '--email', '--login', '--city'])
})

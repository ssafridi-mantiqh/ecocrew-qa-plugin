import { test } from 'node:test'
import assert from 'node:assert/strict'
import { envSummary, checkScope, runCommandFor, buildCheckReport, formatCheck, removedMessage, REMOVED_COMMANDS } from '../src/check.mjs'
import { isWebFlow, ORDER_FLOWS } from '../src/chains/flows.mjs'

const scopeOf = (...args) => checkScope(['check', ...args], { isWebFlow, orderFlows: ORDER_FLOWS })
const okSetup = [{ id: 'node', ok: true, message: 'Node 24' }, { id: 'target', ok: true, message: 'https://x.sandbox.in' }]
const gateRow = (id, status, over = {}) => ({ id, status, mutates: false, missing: [], ask: [], ...over })

test('envSummary lists variable names only, never a value, and hides unset phone variables for the web profile', () => {
  const env = { ECOCREW_ADMIN_URL: 'https://x.sandbox.in', ECOCREW_SUPERADMIN_PASSWORD: 'not-shown-anywhere', ECOCREW_CITY: '  ' }
  const full = envSummary(env, { file: '/h/.env' })
  assert.equal(full.file, '/h/.env')
  assert.ok(full.set.includes('ECOCREW_ADMIN_URL') && full.set.includes('ECOCREW_SUPERADMIN_PASSWORD'))
  assert.ok(full.notSet.includes('ECOCREW_CITY'), 'a blank value counts as not set')
  assert.ok(full.notSet.includes('ECOCREW_EXECUTIVE_MOBILE'))
  assert.doesNotMatch(JSON.stringify(full), /not-shown-anywhere|sandbox/)
  const web = envSummary(env, { profile: 'web' })
  assert.ok(!web.notSet.includes('ECOCREW_EXECUTIVE_MOBILE') && !web.notSet.includes('MAESTRO_BIN'))
  assert.ok(web.notSet.includes('ECOCREW_SUBADMIN_PASSWORD'))
})

test('checkScope reads nothing, an order flow, a module, --id or --tag, and refuses the rest', () => {
  assert.deepEqual(scopeOf(), { kind: 'setup' })
  assert.deepEqual(scopeOf('--profile', 'web'), { kind: 'setup' })
  assert.deepEqual(scopeOf('b2c'), { kind: 'order', flow: 'b2c' })
  assert.deepEqual(scopeOf('dashboard,orders'), { kind: 'checks', flow: 'dashboard,orders' })
  assert.deepEqual(scopeOf('--id', 'x'), { kind: 'checks', id: 'x' })
  assert.deepEqual(scopeOf('--tag', 'lists'), { kind: 'checks', tag: 'lists' })
  assert.throws(() => scopeOf('nope'), /Unknown module "nope".*ecocrew list/)
  assert.throws(() => scopeOf('order', 'b2c'), /ecocrew check b2c/)
})

test('runCommandFor names the command that runs what was checked', () => {
  assert.equal(runCommandFor({ kind: 'order', flow: 'b2b' }), 'ecocrew order b2b')
  assert.equal(runCommandFor({ kind: 'checks', flow: 'roles' }, ['check', 'roles', '--with-phone']), 'ecocrew test roles --with-phone')
  assert.equal(runCommandFor({ kind: 'checks', id: 'x' }), 'ecocrew test --id x')
  assert.equal(runCommandFor({ kind: 'checks', tag: 'lists' }), 'ecocrew test --tag lists')
  assert.equal(runCommandFor({ kind: 'setup' }), 'ecocrew list')
})

test('ready when setup passes and nothing is blocked; a skipped check is not a problem', () => {
  const gate = [gateRow('a', 'ready'), gateRow('b', 'skipped')]
  const r = buildCheckReport({ scope: { kind: 'checks', flow: 'roles' }, profile: 'web', setup: okSetup, gate, next: 'ecocrew test roles' })
  assert.equal(r.ok, true)
  assert.deepEqual([r.checks.ready, r.checks.skipped, r.checks.blocked], [1, 1, 0])
  assert.match(formatCheck(r), /Ready\. Next: ecocrew test roles$/)
})

test('a failed setup line, a blocked check, a blocking preflight finding or all-skipped each make it not ready, with no next command', () => {
  const bad = buildCheckReport({ scope: { kind: 'setup' }, profile: 'web', setup: [{ id: 'secrets', ok: false, message: 'ECOCREW_SUPERADMIN_PASSWORD is not set', fix: 'set it in .env' }], next: 'ecocrew list' })
  assert.equal(bad.ok, false)
  assert.equal(bad.next, null)
  assert.match(formatCheck(bad), /✗ secrets: .*\n\s+fix: set it in \.env[\s\S]*Not ready: 1 thing to fix/)
  const blocked = buildCheckReport({ scope: {}, profile: 'web', setup: okSetup, gate: [gateRow('a', 'blocked', { missing: [{ what: 'executive mobile', fix: 'set ECOCREW_EXECUTIVE_MOBILE' }] })] })
  assert.deepEqual(blocked.problems, ['a: missing executive mobile'])
  assert.match(formatCheck(blocked), /missing executive mobile: set ECOCREW_EXECUTIVE_MOBILE/)
  const pre = buildCheckReport({ scope: { kind: 'order', flow: 'b2c' }, profile: 'full', setup: okSetup, preflight: { blocking: ['an order is still open'], warnings: ['slot limit not set'] } })
  assert.equal(pre.ok, false)
  assert.match(formatCheck(pre), /Before the order[\s\S]*✗ an order is still open[\s\S]*! slot limit not set/)
  const allSkipped = buildCheckReport({ scope: {}, profile: 'web', setup: okSetup, gate: [gateRow('a', 'skipped')] })
  assert.match(allSkipped.problems[0], /all would be skipped/)
})

test('the text names the .env file and the settings by name, and says when no .env was found', () => {
  const env = envSummary({ ECOCREW_ADMIN_URL: 'u' }, { file: null, profile: 'web' })
  const text = formatCheck(buildCheckReport({ scope: { kind: 'setup' }, profile: 'web', setup: okSetup, env }))
  assert.match(text, /Your settings, no \.env file found \(names only; values are never shown\):\n {2}set: ECOCREW_ADMIN_URL/)
  assert.match(text, /^Setup \(Web Admin only\):/)
})

test('every removed command says what replaced it; other words are not removed', () => {
  for (const word of ['init', 'doctor', 'needs', 'preflight', 'run', 'chains']) assert.match(removedMessage(word), new RegExp(`^"${word}" is no longer a command\\. Use: ecocrew `))
  assert.equal(removedMessage('check'), null)
  assert.equal(removedMessage('test'), null)
  assert.match(REMOVED_COMMANDS.preflight, /check b2c/)
})

test('a failed check prints a paste-ready .env snippet with only the missing core names, never a value', async () => {
  const { missingCoreVars, envSnippet } = await import('../src/check.mjs')
  const config = { env: { adminUrl: 'https://x.sandbox.in' }, personas: { superAdmin: { email: '' } } }
  const missing = missingCoreVars(config, { ECOCREW_SUPERADMIN_PASSWORD: '' })
  assert.deepEqual(missing, ['ECOCREW_SUPERADMIN_EMAIL', 'ECOCREW_SUPERADMIN_PASSWORD'])
  assert.deepEqual(missingCoreVars({ env: { adminUrl: 'u' }, personas: { superAdmin: { email: 'e' } } }, { ECOCREW_SUPERADMIN_PASSWORD: 'secret-value' }), [])
  assert.equal(envSnippet([]), null)
  const bad = buildCheckReport({ scope: { kind: 'setup' }, profile: 'web', setup: [{ id: 'target', ok: false, message: 'No Super Admin email is set' }], env: { file: '/h/.env', set: [], notSet: [] }, missingCore: missing })
  const text = formatCheck(bad)
  assert.match(text, /Open \/h\/\.env/)
  assert.match(text, /^ {4}ECOCREW_SUPERADMIN_EMAIL=you@example\.com$/m)
  assert.match(text, /^ {4}ECOCREW_SUPERADMIN_PASSWORD=your-password$/m)
  assert.doesNotMatch(text, /ECOCREW_ADMIN_URL=/)
  assert.doesNotMatch(text, /sandbox/)
  const good = buildCheckReport({ scope: { kind: 'setup' }, profile: 'web', setup: okSetup, missingCore: missing })
  assert.deepEqual(good.missingCore, [], 'a ready check prints no snippet (a saved session can stand in for the password)')
  assert.doesNotMatch(formatCheck(good), /paste these lines/)
})

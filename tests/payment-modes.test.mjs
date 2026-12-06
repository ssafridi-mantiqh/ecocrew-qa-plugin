import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { readPaymentModeRows, pickModeToToggle, setPaymentMode } from '../src/admin/payments.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { runChains } from '../src/chains/run.mjs'
import { loadConfig } from '../src/config.mjs'
import { createRunState } from '../src/state.mjs'
import { NotApplicable } from '../src/not-applicable.mjs'

// rows as the list shows them: [sl, name, description, ON|OFF, actions]
const fresh = () => [['1', 'Cash', 'x', 'ON', ''], ['2', 'Donation', 'x', 'ON', ''], ['3', 'Gpay', 'x', 'OFF', ''], ['4', 'UPI', 'x', 'ON', '']]
function session(rows = fresh(), { confirmAsks = false, ignoreClick = false } = {}) {
  const clicks = []
  const s = {
    clicks, rows, ensureLoggedIn: async () => {}, ensureCity: async () => {}, goto: async () => {},
    page: {
      waitForSelector: async () => {}, waitForTimeout: async () => {},
      locator: () => ({ getByRole: () => ({ count: async () => (confirmAsks ? 1 : 0), first: () => ({ click: async () => clicks.push('confirm') }) }) }),
      evaluate: async (fn, arg) => {
        if (fn.name === 'TABLE_ROWS') return rows
        if (fn.name === 'CLICK_MODE_SWITCH') {
          const r = rows.find((x) => x[1] === arg); if (!r) return false
          clicks.push(`switch:${arg}`); if (!ignoreClick) r[3] = r[3] === 'ON' ? 'OFF' : 'ON'
          return true
        }
        return null
      }
    }
  }
  return s
}

test('readPaymentModeRows keeps every mode with its switch, Cash and OFF included', async () => {
  assert.deepEqual((await readPaymentModeRows(session())).map((m) => [m.name, m.on]), [['Cash', true], ['Donation', true], ['Gpay', false], ['UPI', true]])
})

test('pickModeToToggle never picks Cash, prefers a non-Donation mode, and refuses to leave the customer with none', () => {
  assert.equal(pickModeToToggle([{ name: 'Cash', on: true }, { name: 'Donation', on: true }, { name: 'UPI', on: true }]), 'UPI')
  assert.equal(pickModeToToggle([{ name: 'Donation', on: true }, { name: 'Gpay', on: true }]), 'Gpay')
  assert.equal(pickModeToToggle([{ name: 'Cash', on: true }, { name: 'UPI', on: true }]), null)
  assert.equal(pickModeToToggle([{ name: 'UPI', on: false }, { name: 'Gpay', on: true }, { name: 'Cash', on: true }]), null)
})

test('setPaymentMode clicks only when the state differs, confirms a dialog, and throws when the list does not change', async () => {
  const s = session(); assert.equal(await setPaymentMode(s, 'UPI', false), 'changed'); assert.deepEqual(s.clicks, ['switch:UPI'])
  assert.equal(await setPaymentMode(s, 'UPI', false), 'unchanged'); assert.equal(s.clicks.length, 1)
  const c = session(fresh(), { confirmAsks: true }); await setPaymentMode(c, 'UPI', false); assert.deepEqual(c.clicks, ['switch:UPI', 'confirm'])
  await assert.rejects(setPaymentMode(session(fresh(), { ignoreClick: true }), 'UPI', false), /should be OFF but the list shows ON/)
  await assert.rejects(setPaymentMode(session(), 'Nope', false), /was not found/)
})

test('turn-off-payment-mode switches one off, restore switches it back once, and both are safe when nothing happened', async () => {
  const s = session(); const ctx = {}
  assert.deepEqual(await VOCABULARY['turn-off-payment-mode'](ctx, {}, { session: s }), ['UPI'])
  assert.equal(s.rows.find((r) => r[1] === 'UPI')[3], 'OFF')
  assert.deepEqual(await VOCABULARY['restore-payment-mode'](ctx, {}, { session: s }), ['UPI restored'])
  assert.equal(s.rows.find((r) => r[1] === 'UPI')[3], 'ON')
  assert.deepEqual(await VOCABULARY['restore-payment-mode'](ctx, {}, { session: s }), ['nothing to restore'])
  assert.deepEqual(await VOCABULARY['restore-payment-mode']({}, {}, { session: s }), ['nothing to restore'])
})

test('turn-off-payment-mode is skipped, and changes nothing, when it would leave no other customer-facing mode', async () => {
  const s = session([['1', 'Cash', 'x', 'ON', ''], ['2', 'UPI', 'x', 'ON', '']])
  await assert.rejects(VOCABULARY['turn-off-payment-mode']({}, {}, { session: s }), (e) => e instanceof NotApplicable)
  assert.deepEqual(s.clicks, [])
})

const chain = () => loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY).find((x) => x.id === 'payment-mode-off-reaches-user-app')

test('the payment-mode journey is a phone journey that changes data and always restores in cleanup', () => {
  const c = chain()
  assert.equal(c.kind, 'journey'); assert.equal(c.needs.mutates, true); assert.deepEqual(c.needs.phone, ['customer'])
  assert.equal(c.cleanup[0].do, 'restore-payment-mode')
  assert.deepEqual(c.steps.filter((x) => x.expect).map((x) => x.expect), ['differs', 'same-items'])
})

async function run(overrides) {
  const config = loadConfig(undefined, {}); config.city.name = 'Kadapa'
  const ctx = { config, state: createRunState(config), sessions: { superAdmin: { ensureCity: async () => {} } }, secrets: [], env: {}, runDir: '/tmp/x', log: () => {}, confirm: async () => true }
  const calls = []; let reads = 0
  const vocab = {
    'read-payment-modes': async () => [reads++ === 0 ? ['Donation', 'UPI'] : ['Donation']].flat(),
    'turn-off-payment-mode': async () => { calls.push('off'); return ['UPI'] },
    'read-payout-options': async () => ['Donation'],
    'restore-payment-mode': async () => { calls.push('restore'); return ['UPI restored'] }, ...overrides
  }
  await runChains(ctx, [chain()], vocab)
  return { steps: ctx.state.steps, calls }
}

test('the payment-mode journey passes when the app matches admin, and fails naming the app difference; cleanup restores either way', async () => {
  const ok = await run({}); assert.ok(ok.steps.every((x) => x.status === 'pass'), JSON.stringify(ok.steps.map((x) => [x.id, x.status])))
  assert.deepEqual(ok.calls, ['off', 'restore'])
  const bad = await run({ 'read-payout-options': async () => ['Donation', 'UPI'] })
  assert.match(bad.steps.find((x) => x.status === 'fail').detail, /payout options differ/)
  assert.equal(bad.calls.at(-1), 'restore')
})

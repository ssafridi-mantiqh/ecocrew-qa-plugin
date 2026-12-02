import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseDashboardTotals, readDashboardTotals } from '../src/admin/dashboard.mjs'
import { runChains } from '../src/chains/run.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { loadConfig } from '../src/config.mjs'
import { createRunState } from '../src/state.mjs'

const text = readFileSync(new URL('./fixtures/dashboard-subAdmin.txt', import.meta.url), 'utf8')

test('parseDashboardTotals reads the B2C recent and yearly totals, including Indian digit grouping', () => {
  assert.deepEqual(parseDashboardTotals(text), { recentOrders: 46, recentValue: 57281, yearOrders: 26882, yearValue: 7686029 })
})

test('parseDashboardTotals fails clearly when the dashboard has not finished loading', () => {
  assert.throws(() => parseDashboardTotals('Recent Performance (Last 7 days) | B2C | Refresh'), /dashboard has not finished loading/i)
})

test('readDashboardTotals selects the city, waits for the figures and returns them', async () => {
  const calls = []
  const s = {
    goto: async (p) => calls.push(`goto:${p}`),
    ensureCity: async (c) => calls.push(`city:${c}`),
    page: { waitForTimeout: async () => {}, evaluate: async () => text }
  }
  const out = await readDashboardTotals(s, { city: 'Tirupati', timeoutMs: 1000, intervalMs: 1 })
  assert.equal(out.yearOrders, 26882)
  assert.deepEqual(calls, ['goto:/dashboard', 'city:Tirupati'])
})

test('the differs operator passes when two values differ and fails, naming the value, when they are equal', async () => {
  const mk = (a, b) => ({ id: 'd', title: 'D', connects: ['dashboard'], needs: { personas: ['superAdmin'], mutates: false },
    steps: [{ app: 'x', do: 'a', save: 'a' }, { app: 'x', do: 'b', save: 'b' }, { expect: 'differs', left: 'a', right: 'b', explain: 'Dashboard ignores the city' }] })
  const run = async (a, b) => {
    const config = loadConfig(undefined, {}); config.city.name = 'Kadapa'
    const ctx = { config, state: createRunState(config), sessions: {}, secrets: [], env: {}, runDir: '/tmp/x', log: () => {}, confirm: async () => true }
    await runChains(ctx, [mk()], { a: async () => a, b: async () => b })
    return ctx.state.steps.at(-1)
  }
  assert.equal((await run({ n: 1 }, { n: 2 })).status, 'pass')
  const same = await run({ n: 1 }, { n: 1 })
  assert.equal(same.status, 'fail')
  assert.match(same.detail, /Dashboard ignores the city.*"n":1/)
  assert.equal((await run(undefined, { n: 1 })).status, 'fail')
})

test('the dashboard chain ships and validates against the real vocabulary', () => {
  const chains = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
  assert.ok(chains.some((c) => c.id === 'dashboard-scoped-by-city'))
})

test('readDashboardTotals waits until the figures stop changing (the cards fill in one after another)', async () => {
  const partial = text.replace('Total B2C orders : 46', 'Total B2C orders : 0').replace('Total\t26,882', 'Total\t455')
  const sequence = [partial, partial, text, text, text, text, text]
  let i = 0
  const s = {
    goto: async () => {}, ensureCity: async () => {},
    page: { waitForTimeout: async () => {}, evaluate: async () => sequence[Math.min(i++, sequence.length - 1)] }
  }
  const out = await readDashboardTotals(s, { city: 'Kadapa', timeoutMs: 5000, intervalMs: 1, stableReads: 3 })
  assert.equal(out.yearOrders, 26882, 'the half-loaded figures must not be returned')
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseDashboardTotals, readDashboardTotals, judgeDashboardSections, dashboardAccessOf, HQ_ONLY_SECTIONS } from '../src/admin/dashboard.mjs'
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

const EMPTY = 'View orders map | View service map | Recent Performance (Last 7 days) | B2C | Refresh | Select warehouse | Export | Total B2C orders : 0 | Total orders value : ₹ 0 | No data | B2B | Refresh | Export | Total B2B orders : 0 | Total orders value : ₹ 0 | No data | Monthly Order details | B2C | Refresh | Select warehouse | 2026 | Export | No data | B2B | Refresh | 2026 | Export | No data'

test('parseDashboardTotals reads a city with no orders: zero everywhere when the page says No data', () => {
  assert.deepEqual(parseDashboardTotals(EMPTY), { recentOrders: 0, recentValue: 0, yearOrders: 0, yearValue: 0 })
})

test('parseDashboardTotals still waits (throws) when the yearly card has neither a Total row nor No data yet', () => {
  const loading = 'Recent Performance (Last 7 days) | B2C | Refresh | Total B2C orders : 14 | Total orders value : ₹ 1,392.00 | Day | Monthly Order details | B2C | Refresh | Select warehouse | 2026 | Export'
  assert.throws(() => parseDashboardTotals(loading), /has not finished loading/i)
})

test('a city with only the last-7-days figures and an empty year reads as year zero', () => {
  const t = 'Total B2C orders : 14 | Total orders value : ₹ 1,392.00 | Day | Monthly Order details | B2C | Refresh | Select warehouse | 2026 | Export | No data | B2B | Refresh'
  assert.deepEqual(parseDashboardTotals(t), { recentOrders: 14, recentValue: 1392, yearOrders: 0, yearValue: 0 })
})

const hqText = `Total app installs | 1,204 | Users | Orders | Area-wise analysis | ${text} | Monthly New Users | Festive offers | Cashback referral`

test('judgeDashboardSections: a franchise dashboard (recorded sub-admin page) hides the HQ-only sections and shows the shared figures', () => {
  assert.deepEqual(judgeDashboardSections({ access: 'franchise', text }), [])
  assert.deepEqual(judgeDashboardSections({ access: 'franchise', text: hqText }), HQ_ONLY_SECTIONS.map((s) => `"${s}" is shown to a franchise dashboard (HQ only)`))
})

test('judgeDashboardSections: a full dashboard shows every HQ-only section', () => {
  assert.deepEqual(judgeDashboardSections({ access: 'all', text: hqText }), [])
  assert.deepEqual(judgeDashboardSections({ access: 'all', text }), HQ_ONLY_SECTIONS.map((s) => `"${s}" is missing from a full (dashboard_all) dashboard`))
})

test('judgeDashboardSections: both levels must show the shared B2C figures', () => {
  assert.deepEqual(judgeDashboardSections({ access: 'franchise', text: 'Recent Performance | B2C' }), ['The shared B2C figures (Recent Performance) are not on the dashboard'])
})

test('dashboardAccessOf reads the role tree: All wins, then Franchise, a bare Dashboard is the legacy full access', () => {
  assert.equal(dashboardAccessOf(['Dashboard', 'All', 'Franchise']), 'all')
  assert.equal(dashboardAccessOf(['Franchise', 'Users']), 'franchise')
  assert.equal(dashboardAccessOf(['Dashboard']), 'all')
  assert.equal(dashboardAccessOf(['Users']), 'none')
})

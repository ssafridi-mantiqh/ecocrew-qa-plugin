import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { readCityList, judgeCityList } from '../src/admin/cities.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { runChains } from '../src/chains/run.mjs'
import { loadConfig } from '../src/config.mjs'
import { createRunState } from '../src/state.mjs'

const PAGES = [[['1', 'Alpha', 'State A', ''], ['2', 'Beta', 'State B', '']], [['3', 'Gamma', 'State C', '']]]
function session(options = ['Alpha', 'Beta', 'Gamma']) {
  let n = 0; const went = []
  return {
    went, ensureLoggedIn: async () => {}, ensureCity: async () => {}, goto: async (p) => { went.push(p); n = 0 }, cityOptions: async () => options,
    page: { waitForSelector: async () => {}, waitForTimeout: async () => {}, evaluate: async (fn) => (fn.name === 'CLICK_NEXT' ? (n < PAGES.length - 1 ? (n++, true) : false) : PAGES[n]) }
  }
}

test('readCityList reads every page as {city, state}', async () => {
  assert.deepEqual(await readCityList(session()), [{ city: 'Alpha', state: 'State A' }, { city: 'Beta', state: 'State B' }, { city: 'Gamma', state: 'State C' }])
})

test('judgeCityList flags blanks, repeats and a missing configured city; a sound list passes', () => {
  const ok = [{ city: 'Alpha', state: 'S' }, { city: 'Beta', state: 'S' }]
  assert.deepEqual(judgeCityList(ok, 'alpha'), [])
  const bad = judgeCityList([{ city: 'Alpha', state: '' }, { city: ' ', state: 'S' }, { city: 'alpha', state: 'S' }], 'Zed').join(';')
  assert.match(bad, /Alpha has no state.*no city name.*listed more than once.*"Zed" is not in the City list/s)
})

test('read-city-selector opens the dashboard first, because the selector is not on the City page', async () => {
  const s = session()
  assert.deepEqual(await VOCABULARY['read-city-selector']({}, {}, { session: s }), ['Alpha', 'Beta', 'Gamma'])
  assert.deepEqual(s.went, ['/dashboard'])
})

async function run(options, listed) {
  const config = loadConfig(undefined, {}); config.city.name = 'Alpha'
  const s = session(options)
  const ctx = { config, state: createRunState(config), sessions: { superAdmin: s }, secrets: [], env: {}, runDir: '/tmp/x', log: () => {}, confirm: async () => true }
  const chain = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY).find((x) => x.id === 'city-list-matches-selector')
  assert.equal(chain.kind, 'journey'); assert.equal(chain.needs.mutates, false)
  await runChains(ctx, [chain], VOCABULARY)
  return ctx.state.steps
}

test('the cities journey passes when list and selector agree, and fails naming the mismatch when they do not', async () => {
  const ok = await run(['Gamma', 'Alpha', 'Beta'])
  assert.ok(ok.every((x) => x.status === 'pass'), JSON.stringify(ok))
  const bad = (await run(['Alpha', 'Beta'])).find((x) => x.status === 'fail')
  assert.match(bad.detail, /City list and the header city selector show different cities/)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { resolveArgs } from '../src/chains/args.mjs'
import { readCityOptionsOn } from '../src/admin/session.mjs'

const ctx = (over = {}) => ({ config: { city: { name: 'Home' }, customer: {} }, sessions: {}, ...over })

test('{{city}} is the configured city and plain values pass through untouched', async () => {
  assert.deepEqual(await resolveArgs({ city: '{{city}}', n: 2, list: ['a'], x: 'Evening Slot' }, ctx()), { city: 'Home', n: 2, list: ['a'], x: 'Evening Slot' })
})

test('{{city}} falls back to the header city of the run, which never becomes the configured city', async () => {
  const c = ctx({ state: { headerCity: 'Shown' }, cityOptions: async () => ['Shown', 'Other'] })
  c.config.city = {}
  assert.equal((await resolveArgs({ city: '{{city}}' }, c)).city, 'Shown')
  assert.equal((await resolveArgs({ c: '{{comparisonCity}}' }, c)).c, 'Other', 'the comparison city is another city than the header one')
  assert.equal(c.config.city.name, undefined, 'no login is switched to it before each step')
  assert.equal((await resolveArgs({ city: '{{city}}' }, ctx({ state: { headerCity: 'Shown' } }))).city, 'Home', 'a configured city wins')
})

test('{{comparisonCity}}: configured name wins; otherwise the first other city in the live selector', async () => {
  const c = ctx(); c.config.city.comparisonName = 'Elsewhere'
  assert.equal((await resolveArgs({ c: '{{comparisonCity}}' }, c)).c, 'Elsewhere')
  const auto = ctx({ cityOptions: async () => ['Home', 'Alpha', 'Beta'] })
  assert.equal((await resolveArgs({ c: '{{comparisonCity}}' }, auto)).c, 'Alpha')
  assert.equal(auto.autoPicked.comparisonCity, 'Alpha', 'the pick is recorded so the report can say it was automatic')
})

test('no other city to compare with asks a person (input gate), it does not guess', async () => {
  await assert.rejects(() => resolveArgs({ c: '{{comparisonCity}}' }, ctx({ cityOptions: async () => ['Home'] })), (e) => e.code === 'NEEDS_HUMAN' && e.gate.kind === 'input' && /comparisonName/.test(e.gate.resume))
})

test('{{group}} comes from customer.group; missing means ask a person', async () => {
  const c = ctx(); c.config.customer.group = 'North Zone'
  assert.equal((await resolveArgs({ g: '{{group}}' }, c)).g, 'North Zone')
  await assert.rejects(() => resolveArgs({ g: '{{group}}' }, ctx()), (e) => e.code === 'NEEDS_HUMAN' && /customer\.group/.test(e.gate.resume))
})

test('an unknown placeholder is an error, not a silent literal', async () => {
  await assert.rejects(() => resolveArgs({ g: '{{nope}}' }, ctx()), /Unknown placeholder/)
})

test('readCityOptionsOn lists the selector options and closes it', async () => {
  const log = []
  const page = {
    locator: (sel) => ({ first: () => ({ click: async () => log.push('open') }), evaluateAll: async () => ['Home', ' Alpha ', ''] , all: async () => [] }),
    keyboard: { press: async (k) => log.push(k) }, waitForTimeout: async () => {}
  }
  assert.deepEqual(await readCityOptionsOn(page), ['Home', 'Alpha'])
  assert.deepEqual(log, ['open', 'Escape'])
})

test('no chain file names a sandbox city or group: those come from config, discovery or a person', () => {
  const dir = new URL('../chains/', import.meta.url)
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.yaml'))) {
    const code = readFileSync(new URL(f, dir), 'utf8').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')
    for (const name of ['Kadapa', 'Tirupati', 'Sanjeev Nagar', 'Rayachoti']) assert.ok(!code.includes(name), `${f} names ${name}`)
  }
})

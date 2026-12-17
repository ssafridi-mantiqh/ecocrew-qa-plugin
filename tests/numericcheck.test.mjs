import { test } from 'node:test'
import assert from 'node:assert/strict'
import { numericProbes, judgeNumericProbe, judgeBlockedWrites, isBeacon, checkNumericValidation } from '../src/admin/numericcheck.mjs'

test('counts and amounts must refuse negative, letters, whitespace, blank and huge values', () => {
  for (const kind of ['amount', 'count']) assert.deepEqual(numericProbes(kind).map((p) => p.name), ['negative', 'letters', 'whitespace', 'blank', 'huge'])
})

test('coordinates may be negative, so they are probed for range instead', () => {
  const lat = numericProbes('lat')
  assert.ok(!lat.some((p) => p.name === 'negative'))
  assert.deepEqual(lat.filter((p) => p.name === 'out-of-range').map((p) => p.value), ['91', '-91'])
  assert.deepEqual(numericProbes('lng').filter((p) => p.name === 'out-of-range').map((p) => p.value), ['181', '-181'])
  assert.deepEqual(numericProbes('percent').filter((p) => p.name === 'out-of-range').map((p) => p.value), ['101'])
})

test('an unknown field kind is a programming error', () => {
  assert.throws(() => numericProbes('money'), /Unknown numeric field kind/)
})

test('a probe with no message is a problem, with a message it is fine, and an unexercised form is no verdict', () => {
  assert.deepEqual(judgeNumericProbe({ where: 'w', field: 'f', probe: 'negative', value: '-5', errors: ['Enter a positive number'] }), [])
  assert.equal(judgeNumericProbe({ where: '/city', field: 'Radius', probe: 'negative', value: '-5', errors: [] })[0], '/city: field "Radius": negative ("-5") is accepted with no message')
  assert.deepEqual(judgeNumericProbe({ where: 'w', field: 'f', probe: 'blank', value: '', errors: null }), [])
})

test('a write the form tried to send is reported as a problem', () => {
  assert.deepEqual(judgeBlockedWrites([]), [])
  assert.match(judgeBlockedWrites(['POST /city'])[0], /tried to save.*POST \/city/)
})

test('analytics beacons are not form saves; real API writes are', () => {
  const knownExternal = ['static.cloudflareinsights.com']
  assert.ok(isBeacon({ url: 'https://admin.test/cdn-cgi/rum?', resourceType: 'xhr', knownExternal }))
  assert.ok(isBeacon({ url: 'https://static.cloudflareinsights.com/x', resourceType: 'fetch', knownExternal }))
  assert.ok(isBeacon({ url: 'https://analytics.test/collect', resourceType: 'ping' }))
  assert.ok(!isBeacon({ url: 'https://api.test/sandbox/city', resourceType: 'xhr', knownExternal }))
  assert.ok(!isBeacon({ url: 'https://api.test/city?from=/cdn-cgi/rum', resourceType: 'fetch', knownExternal }))
})

test('the write guard aborts every write but reports only the form save, not the RUM beacon', async () => {
  let guard
  const aborted = []
  const send = (url) => guard({ request: () => ({ method: () => 'POST', url: () => url, resourceType: () => 'xhr' }), continue: () => assert.fail('a write was let through'), abort: () => aborted.push(url) })
  const s = {
    context: { route: async (_, g) => { guard = g }, unroute: async () => {} },
    page: { setDefaultTimeout() {}, waitForTimeout: async () => {}, keyboard: { press: async () => {} } },
    goto: async () => { await send('https://admin.test/cdn-cgi/rum'); await send('https://api.test/city'); throw new Error('stop here') }
  }
  assert.deepEqual(await checkNumericValidation(s, [{ path: '/city', openLabel: 'Add', fields: [] }]), judgeBlockedWrites(['POST /city']))
  assert.equal(aborted.length, 2)
})

import { judgeConcurrentEdit } from '../src/admin/concurrency.mjs'

const A = { message: 'edit A', saved: { closed: true, notice: 'Updated' } }
const B = (o = {}) => ({ message: 'edit B', saved: { closed: true, notice: 'Updated', ...o } })

test('judgeConcurrentEdit: a second save that silently replaces the first is a problem; with a conflict message it is not', () => {
  const silent = judgeConcurrentEdit({ a: A, b: B(), finalMessage: 'edit B', crashed: false })
  assert.equal(silent.outcome, 'last-write-wins-silent')
  assert.match(silent.problems[0], /silently replaced/)
  const warned = judgeConcurrentEdit({ a: A, b: B({ notice: 'This record was changed by someone else' }), finalMessage: 'edit B', crashed: false })
  assert.deepEqual(warned.problems, [])
  assert.equal(warned.outcome, 'last-write-wins-with-warning')
})

test('judgeConcurrentEdit: a refused second save is fine when the admin was told, a dropped one is not; a crash or a third value is always a problem', () => {
  assert.deepEqual(judgeConcurrentEdit({ a: A, b: B({ closed: false, notice: '' }), finalMessage: 'edit A', crashed: false }).problems, [])
  assert.match(judgeConcurrentEdit({ a: A, b: B({ closed: true, notice: '' }), finalMessage: 'edit A', crashed: false }).problems[0], /dropped/)
  assert.ok(judgeConcurrentEdit({ a: A, b: B(), finalMessage: 'edit B', crashed: true }).problems.some((p) => /crashed/.test(p)))
  const odd = judgeConcurrentEdit({ a: A, b: B(), finalMessage: 'something else', crashed: false })
  assert.equal(odd.outcome, 'neither')
})

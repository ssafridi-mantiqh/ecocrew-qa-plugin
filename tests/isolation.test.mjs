import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { fileURLToPath } from 'node:url'
import { swapWarehouses, classifyProbe, captureScopedUrls, probeCrossCity } from '../src/chains/isolation.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'

const resp = (st, body) => ({ st, text: body })

test('swapWarehouses replaces the warehouse ids in a query string and leaves the rest alone', () => {
  assert.equal(swapWarehouses('https://x/sandbox/order?page=1&limit=10&status=a&warehouseIds=AAA', 'BBB'), 'https://x/sandbox/order?page=1&limit=10&status=a&warehouseIds=BBB')
  assert.equal(swapWarehouses('https://x/sandbox/y?warehouse_id=AAA&z=1', 'BBB'), 'https://x/sandbox/y?warehouse_id=BBB&z=1')
})

test('classifyProbe: denied, scoped to the session, and leak are told apart', () => {
  const own = resp(200, '[1,2,3]'), other = resp(200, '[9]')
  assert.equal(classifyProbe({ own, probe: resp(403, 'no'), reference: other }), 'denied')
  assert.equal(classifyProbe({ own, probe: resp(401, 'no'), reference: other }), 'denied')
  assert.equal(classifyProbe({ own, probe: resp(200, '[1,2,3]'), reference: other }), 'scoped')
  assert.equal(classifyProbe({ own, probe: resp(200, '[9]'), reference: other }), 'leak')
})

test('classifyProbe: when the other city looks the same as own, nothing can be concluded', () => {
  const same = resp(200, '[1,2,3]')
  assert.equal(classifyProbe({ own: same, probe: same, reference: same }), 'inconclusive')
})

test('classifyProbe: a response that matches neither own nor the reference is flagged to check, not called a leak', () => {
  assert.equal(classifyProbe({ own: resp(200, 'a'), probe: resp(200, 'b'), reference: resp(200, 'c') }), 'check')
})

test('captureScopedUrls records the first scoped GET per endpoint while the pages load', async () => {
  const page = new EventEmitter()
  page.url = () => 'x'
  const session = {
    page: Object.assign(page, { waitForTimeout: async () => {} }),
    goto: async () => {
      page.emit('request', { method: () => 'GET', url: () => 'https://h/sandbox/order?page=1&warehouseIds=W1' })
      page.emit('request', { method: () => 'GET', url: () => 'https://h/sandbox/order?page=2&warehouseIds=W1' })
      page.emit('request', { method: () => 'POST', url: () => 'https://h/sandbox/order?warehouseIds=W9' })
      page.emit('request', { method: () => 'GET', url: () => 'https://h/sandbox/other?warehouseIds=W1' })
    }
  }
  const found = await captureScopedUrls(session, ['/p'], ['/order'])
  assert.deepEqual([...found.keys()], ['/order'])
  assert.equal(found.get('/order'), 'https://h/sandbox/order?page=1&warehouseIds=W1')
})

test('probeCrossCity lists the endpoints where the sub-admin can read another city, and passes when all are denied or scoped', async () => {
  const bodies = { own: '[1,2,3]', other: '[9]' }
  const mk = (probeBody, probeStatus = 200) => {
    const sub = { persona: 'subAdmin', fetchText: async (u) => (u.includes('WOTHER') ? { st: probeStatus, text: probeBody } : { st: 200, text: bodies.own }) }
    const sup = { persona: 'superAdmin', fetchText: async () => ({ st: 200, text: bodies.other }) }
    return { sub, sup }
  }
  const urls = new Map([['/order', 'https://h/sandbox/order?warehouseIds=WOWN']])
  const otherUrls = new Map([['/order', 'https://h/sandbox/order?warehouseIds=WOTHER']])
  const leaky = mk('[9]')
  assert.deepEqual(await probeCrossCity({ sub: leaky.sub, sup: leaky.sup, own: urls, other: otherUrls }), ['/order'])
  const denied = mk('no', 403)
  assert.deepEqual(await probeCrossCity({ sub: denied.sub, sup: denied.sup, own: urls, other: otherUrls }), [])
})

test('probeCrossCity fails when an endpoint was never seen, instead of passing on nothing', async () => {
  await assert.rejects(probeCrossCity({ sub: {}, sup: {}, own: new Map(), other: new Map(), endpoints: ['/order'] }), /No scoped request for \/order/)
})

test('the isolation chain ships and validates against the real vocabulary', () => {
  const chains = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
  assert.ok(chains.some((c) => c.id === 'franchise-cannot-read-other-cities'))
})

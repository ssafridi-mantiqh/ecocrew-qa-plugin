import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyEntry, summarizeNetwork, normalizeEndpoint } from '../src/network.mjs'

const e = (o = {}) => ({ persona: 'superAdmin', step: 'assign', method: 'GET', url: 'https://api/sandbox/orders', status: 200, durationMs: 100, ...o })
const opts = { slowMs: 3000, knownSlow: ['/pickup-schedule'], expectedStatuses: { 401: 'before sign-in' } }

test('a 500 is a server error and a 404 is a client error', () => {
  assert.equal(classifyEntry(e({ status: 500 }), opts), 'server-error')
  assert.equal(classifyEntry(e({ status: 404 }), opts), 'client-error')
  assert.equal(classifyEntry(e(), opts), 'ok')
})

test('a 401 is expected noise, not a finding', () => {
  assert.equal(classifyEntry(e({ status: 401 }), opts), 'expected')
  assert.deepEqual(summarizeNetwork([e({ status: 401 })], [], opts).findings, [])
})

test('a request that never completed is "failed"', () => {
  assert.equal(classifyEntry(e({ status: null, failure: 'net::ERR_ABORTED' }), opts), 'failed')
})

test('a slow call is a warning, but a known-slow endpoint is only info', () => {
  const slow = e({ durationMs: 7000 })
  assert.equal(classifyEntry(slow, opts), 'slow')
  const f = summarizeNetwork([slow, e({ url: 'https://api/sandbox/pickup-schedule', durationMs: 7000 })], [], opts).findings
  assert.equal(f.find((x) => x.endpoint === '/orders').severity, 'warn')
  assert.equal(f.find((x) => x.endpoint === '/pickup-schedule').severity, 'info')
})

test('normalizeEndpoint drops the host prefix, ids and query values (so no token is kept)', () => {
  const n = normalizeEndpoint('https://ecocrew.mantiqh.in/sandbox/orders/6bab3ca5-5c92-4e7d-9b0d-d26e2de2d2dc?token=abc123&page=2')
  assert.equal(n, '/orders/:id')
  assert.ok(!n.includes('abc123'))
})

test('findings carry severity, kind, persona, step and endpoint; a 500 is an error', () => {
  const f = summarizeNetwork([e({ status: 500, bodySnippet: 'boom' })], [], opts).findings
  assert.equal(f.length, 1)
  assert.deepEqual({ s: f[0].severity, k: f[0].kind, p: f[0].persona, st: f[0].step, ep: f[0].endpoint }, { s: 'error', k: 'server-error', p: 'superAdmin', st: 'assign', ep: '/orders' })
  assert.match(f[0].detail, /500/)
})

test('byEndpoint groups calls with p50, max and error count', () => {
  const rows = summarizeNetwork([e({ durationMs: 100 }), e({ durationMs: 300 }), e({ durationMs: 200, status: 500 })], [], opts).byEndpoint
  assert.deepEqual(rows, [{ endpoint: '/orders', calls: 3, p50Ms: 200, maxMs: 300, errors: 1 }])
})

test('console errors become findings with token values redacted', () => {
  const f = summarizeNetwork([], [{ persona: 'subAdmin', step: 'x', text: 'Failed GET /a?token=secretvalue' }], opts).findings
  assert.equal(f.length, 1)
  assert.equal(f[0].kind, 'console-error')
  assert.ok(!f[0].detail.includes('secretvalue'))
})

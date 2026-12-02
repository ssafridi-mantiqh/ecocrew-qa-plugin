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
  assert.equal(classifyEntry(e({ status: null, failure: 'net::ERR_CONNECTION_RESET' }), opts), 'failed')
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

test('a request aborted by page navigation is info, not an error', () => {
  const aborted = e({ status: null, failure: 'net::ERR_ABORTED' })
  assert.equal(classifyEntry(aborted, opts), 'aborted')
  assert.equal(summarizeNetwork([aborted], [], opts).findings[0].severity, 'info')
})

test('a 401 on the session refresh endpoint is expected, but a 401 elsewhere is still a warning', () => {
  const o = { ...opts, expectedStatuses: {}, expected401: ['/session/refresh'] }
  assert.equal(classifyEntry(e({ url: 'https://api/sandbox/session/refresh', status: 401 }), o), 'expected')
  assert.equal(classifyEntry(e({ status: 401 }), o), 'client-error')
})

test('a failed call to an external host is a warning that names the host', () => {
  const f = summarizeNetwork([e({ url: 'localhost:3000/api/x', status: null, failure: 'net::ERR_CONNECTION_REFUSED', external: true })], [], opts).findings
  assert.equal(f[0].severity, 'warn')
  assert.equal(f[0].kind, 'external-failure')
  assert.match(f[0].detail, /localhost:3000/)
})

test('repeated problems on one endpoint become one finding with a count and the worst time', () => {
  const calls = [3500, 7000, 4000].map((durationMs) => e({ durationMs, url: 'https://api/sandbox/analysis/top-material-analysis' }))
  const f = summarizeNetwork(calls, [], opts).findings
  assert.equal(f.length, 1)
  assert.equal(f[0].count, 3)
  assert.match(f[0].detail, /3 slow calls.*median 4000 ms.*max 7000 ms/)
})

test('an external host listed as known noise (analytics beacon) is info only', () => {
  const beacon = e({ url: 'static.cloudflareinsights.com', status: null, failure: 'net::ERR_CONNECTION_REFUSED', external: true })
  const f = summarizeNetwork([beacon, beacon], [], { ...opts, knownExternal: ['static.cloudflareinsights.com'] }).findings
  assert.equal(f.length, 1)
  assert.equal(f[0].severity, 'info')
})

test('identical console errors are reported once with a count', () => {
  const c = { persona: 'superAdmin', step: 'a', text: 'Failed to load resource: net::ERR_CONNECTION_REFUSED' }
  const f = summarizeNetwork([], [c, c, c], opts).findings
  assert.equal(f.length, 1)
  assert.equal(f[0].count, 3)
  assert.match(f[0].detail, /3 times/)
})

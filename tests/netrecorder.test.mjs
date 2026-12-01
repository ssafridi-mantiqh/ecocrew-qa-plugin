import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createNetRecorder } from '../src/netrecorder.mjs'

const API = 'https://ecocrew.mantiqh.in/sandbox'
const order = []
const response = (url, status, { method = 'GET', ms = 120, body = '' } = {}) => ({
  url: () => url,
  status: () => status,
  request: () => ({ method: () => method, timing: () => { order.push('timing'); return { startTime: 0, responseEnd: ms } } }),
  text: async () => body,
  finished: async () => { order.push('finished'); return null }
})

function setup() {
  const context = new EventEmitter()
  const page = new EventEmitter()
  const rec = createNetRecorder({ persona: 'superAdmin', apiBase: API })
  rec.attach(context, page)
  return { context, page, rec }
}
const settle = () => new Promise((r) => setImmediate(r))

test('records method, normalised path, status, duration and the current step for API calls', async () => {
  const { context, rec } = setup()
  rec.setStep('assign')
  context.emit('response', response(`${API}/orders/6bab3ca5-5c92-4e7d-9b0d-d26e2de2d2dc?token=abc`, 200, { ms: 340 }))
  await settle()
  assert.deepEqual(rec.entries().map(({ persona, step, method, status, durationMs }) => ({ persona, step, method, status, durationMs })),
    [{ persona: 'superAdmin', step: 'assign', method: 'GET', status: 200, durationMs: 340 }])
  assert.ok(!rec.entries()[0].url.includes('abc') && rec.entries()[0].url.includes('/orders/:id'))
})

test('an entry never carries headers, cookies, authorization or a request body', async () => {
  const { context, rec } = setup()
  context.emit('response', response(`${API}/orders`, 200))
  await settle()
  const keys = Object.keys(rec.entries()[0]).join(' ').toLowerCase()
  for (const bad of ['header', 'cookie', 'authorization', 'postdata', 'requestbody']) assert.ok(!keys.includes(bad), bad)
})

test('ignores calls that are not to the configured API host', async () => {
  const { context, rec } = setup()
  context.emit('response', response('https://fonts.googleapis.com/css', 200))
  context.emit('response', response('https://ecocrew-sandbox.mantiqh.in/static/app.js', 200))
  await settle()
  assert.equal(rec.entries().length, 0)
})

test('keeps a short redacted body snippet only for error responses', async () => {
  const { context, rec } = setup()
  context.emit('response', response(`${API}/a`, 200, { body: 'fine' }))
  context.emit('response', response(`${API}/b`, 500, { body: `boom token=SECRET123 ${'x'.repeat(500)}` }))
  await settle()
  const [ok, bad] = rec.entries()
  assert.equal(ok.bodySnippet, undefined)
  assert.ok(bad.bodySnippet.length <= 300)
  assert.ok(!bad.bodySnippet.includes('SECRET123'))
})

test('records failed requests and page console errors', async () => {
  const { context, page, rec } = setup()
  rec.setStep('x')
  context.emit('requestfailed', { url: () => `${API}/c`, method: () => 'GET', failure: () => ({ errorText: 'net::ERR_ABORTED' }) })
  page.emit('console', { type: () => 'error', text: () => 'Uncaught thing' })
  page.emit('console', { type: () => 'log', text: () => 'noise' })
  page.emit('pageerror', new Error('page blew up'))
  await settle()
  assert.equal(rec.entries()[0].failure, 'net::ERR_ABORTED')
  assert.deepEqual(rec.consoleErrors().map((c) => c.text), ['Uncaught thing', 'page blew up'])
  assert.equal(rec.consoleErrors()[0].step, 'x')
})

test('collectNetwork merges every session recorder into one summary and skips sessions without a recorder', async () => {
  const { collectNetwork } = await import('../src/netrecorder.mjs')
  const a = setup()
  const b = setup()
  a.context.emit('response', response(`${API}/orders`, 500))
  b.context.emit('response', response(`${API}/orders`, 200))
  await settle()
  const sum = collectNetwork({ superAdmin: { net: a.rec }, subAdmin: { net: b.rec }, other: {} }, { slowMs: 3000 })
  assert.equal(sum.byEndpoint[0].calls, 2)
  assert.equal(sum.findings.length, 1)
})

test('the duration is read only after the response has finished (timing is not final before that)', async () => {
  const { context, rec } = setup()
  order.length = 0
  context.emit('response', response(`${API}/orders`, 200, { ms: 250 }))
  await settle()
  assert.deepEqual(order, ['finished', 'timing'])
  assert.equal(rec.entries()[0].durationMs, 250)
})

test('a failed request to a host other than the API is recorded as external with host only (paths can carry site ids)', async () => {
  const { context, rec } = setup()
  context.emit('requestfailed', { url: () => 'http://localhost:3000/api/x?token=zzz', method: () => 'GET', failure: () => ({ errorText: 'net::ERR_CONNECTION_REFUSED' }) })
  await settle()
  assert.equal(rec.entries().length, 1)
  assert.equal(rec.entries()[0].external, true)
  assert.equal(rec.entries()[0].url, 'localhost:3000')
})

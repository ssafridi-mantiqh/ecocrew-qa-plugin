import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { detectApiBase, createNetRecorder } from '../src/netrecorder.mjs'

const ADMIN = 'https://ecocrew-sandbox.mantiqh.in'

test('detectApiBase finds origin plus the shared stage prefix when every call carries it', () => {
  const urls = ['https://ecocrew.mantiqh.in/sandbox/order?x=1', 'https://ecocrew.mantiqh.in/sandbox/city', 'https://ecocrew.mantiqh.in/sandbox/warehouse/9']
  assert.equal(detectApiBase(urls, ADMIN), 'https://ecocrew.mantiqh.in/sandbox')
})

test('detectApiBase returns the bare origin when first path segments differ', () => {
  const urls = ['https://api.x.in/order', 'https://api.x.in/city', 'https://api.x.in/warehouse/9']
  assert.equal(detectApiBase(urls, ADMIN), 'https://api.x.in')
})

test('detectApiBase ignores the admin host itself and needs at least 2 calls to commit; otherwise null', () => {
  assert.equal(detectApiBase([`${ADMIN}/static/a.js`, `${ADMIN}/dashboard`], ADMIN), null)
  assert.equal(detectApiBase(['https://api.x.in/order'], ADMIN), null)
  assert.equal(detectApiBase([], ADMIN), null)
})

test('detectApiBase picks the busiest foreign origin', () => {
  const urls = ['https://cdn.other.com/a', 'https://api.x.in/order', 'https://api.x.in/city', 'https://api.x.in/user']
  assert.equal(detectApiBase(urls, ADMIN), 'https://api.x.in')
})

const xhr = (url, status = 200) => ({ url: () => url, status: () => status, request: () => ({ method: () => 'GET', timing: () => ({ responseEnd: 10 }), resourceType: () => 'xhr' }), text: async () => '', finished: async () => null })
const settle = () => new Promise((r) => setImmediate(r))

test('a recorder with no api base records admin API calls (xhr to a foreign host) and reports the detected base', async () => {
  const context = new EventEmitter(); const page = new EventEmitter()
  const rec = createNetRecorder({ persona: 'superAdmin', apiBase: '', adminUrl: ADMIN })
  rec.attach(context, page)
  context.emit('response', xhr('https://ecocrew.mantiqh.in/sandbox/order'))
  context.emit('response', xhr('https://ecocrew.mantiqh.in/sandbox/city'))
  await settle()
  assert.equal(rec.detectedApiBase(), 'https://ecocrew.mantiqh.in/sandbox')
  assert.deepEqual(rec.entries().map((e) => e.url), ['/order', '/city'])
})

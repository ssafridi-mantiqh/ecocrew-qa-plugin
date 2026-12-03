import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgeCsHandoff, redactToken } from '../src/admin/issues.mjs'

const href = 'https://cs.example.test/access-check?token=SECRETVALUE'
const base = { href, adminHost: 'admin.example.test' }

test('a link with a token that lands on a CS screen is fine', () => {
  assert.deepEqual(judgeCsHandoff({ ...base, landedUrl: 'https://cs.example.test/' }), [])
})

test('landing on the CS sign-in page is a problem, and no token leaks', () => {
  const p = judgeCsHandoff({ ...base, landedUrl: 'https://cs.example.test/auth/sign-in' })
  assert.equal(p.length, 1)
  assert.match(p[0], /sign-in/)
  assert.ok(!p.join().includes('SECRETVALUE'))
})

test('a missing link, missing token, wrong path or self-link are reported', () => {
  assert.match(judgeCsHandoff({ ...base, href: null, landedUrl: null })[0], /no "Customer issues" link/)
  assert.ok(judgeCsHandoff({ ...base, href: 'https://cs.example.test/access-check', landedUrl: 'https://cs.example.test/' }).some((x) => /no token/.test(x)))
  assert.ok(judgeCsHandoff({ ...base, href: 'https://cs.example.test/home?token=a', landedUrl: 'https://cs.example.test/' }).some((x) => /access-check/.test(x)))
  assert.ok(judgeCsHandoff({ ...base, href: 'https://admin.example.test/access-check?token=a', landedUrl: 'https://admin.example.test/' }).some((x) => /itself/.test(x)))
  assert.ok(judgeCsHandoff({ ...base, landedUrl: null }).some((x) => /did not open/.test(x)))
})

test('redactToken hides the token value', () => {
  assert.equal(redactToken('https://x/y?a=1&token=abc.def&b=2'), 'https://x/y?a=1&token=<redacted>&b=2')
})

test('a navigation error quoting the handoff URL never carries the token', async () => {
  const { checkCustomerIssuesHandoff } = await import('../src/admin/issues.mjs')
  const href = 'https://cs.example/in?token=SECRETVALUE'
  const tab = { goto: async () => { throw new Error(`page.goto: net::ERR_FAILED at ${href}`) }, close: async () => {} }
  const session = {
    baseUrl: 'https://admin.example', goto: async () => {},
    page: { evaluate: async () => href },
    context: { newPage: async () => tab }
  }
  await assert.rejects(checkCustomerIssuesHandoff(session), (err) => !/SECRETVALUE/.test(err.message) && /<redacted>/.test(err.message))
})

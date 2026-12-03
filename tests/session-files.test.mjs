import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sessionFilePath } from '../src/admin/session.mjs'

test('session files are per URL and persona, so environments never share cookies', () => {
  const a = sessionFilePath('/s', 'https://a.sandbox.in', 'superAdmin')
  assert.notEqual(a, sessionFilePath('/s', 'https://b.sandbox.in', 'superAdmin'))
  assert.notEqual(a, sessionFilePath('/s', 'https://a.sandbox.in', 'subAdmin'))
  assert.equal(a, sessionFilePath('/s', 'https://a.sandbox.in/', 'superAdmin'), 'a trailing slash is the same URL')
  assert.match(a, /^\/s\/[0-9a-f]{12}-superAdmin\.json$/)
})

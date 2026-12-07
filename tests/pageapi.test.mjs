import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withParams } from '../src/admin/pageapi.mjs'

test('withParams replaces part of the path and sets query values of a captured API url, keeping host and base path', () => {
  assert.equal(withParams('https://api.example.in/sandbox/admin-auth/admins?page=2&limit=10', { replace: ['admin-auth/admins', 'admin-roles'], params: { page: 1, limit: 1000 } }), 'https://api.example.in/sandbox/admin-roles?page=1&limit=1000')
  assert.equal(withParams('https://api.example.in/user?limit=10&page=1', { params: { limit: 50 } }), 'https://api.example.in/user?limit=50&page=1')
})

test('withParams refuses a replace that does not match, instead of calling the wrong endpoint', () => {
  assert.throws(() => withParams('https://api.example.in/user?page=1', { replace: ['admin-roles', 'x'] }), /no "admin-roles"/)
})

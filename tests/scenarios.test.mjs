import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgeRefresh, judgeApiFailure, judgeSessionExpiry, SEARCH_PROBES, pathsForLabels } from '../src/admin/scenarios.mjs'
import { boundaryValues, FIELD_KINDS } from '../src/chains/boundary.mjs'

test('a refresh that leaves a blank page, the sign-in page or a page error is a problem; a normal page is not', () => {
  assert.deepEqual(judgeRefresh({ path: '/a', before: 'Orders list with rows', afterUrl: 'https://x/a', after: 'Orders list with rows', pageErrors: [] }), [])
  assert.match(judgeRefresh({ path: '/a', before: 'Orders list with rows', afterUrl: 'https://x/a', after: '', pageErrors: [] })[0], /blank page after refresh/)
  assert.match(judgeRefresh({ path: '/a', before: 'Orders list', afterUrl: 'https://x/auth/sign-in', after: 'Sign in', pageErrors: [] })[0], /signed out after refresh/)
  assert.match(judgeRefresh({ path: '/a', before: 'Orders list', afterUrl: 'https://x/a', after: 'Orders list text here', pageErrors: ['Cannot read properties of undefined'] })[0], /page error after refresh.*Cannot read/)
})

test('when the API fails the page must still render a shell with a message, not crash or stay blank', () => {
  assert.deepEqual(judgeApiFailure({ path: '/a', shellVisible: true, text: 'Something went wrong. Retry', pageErrors: [] }), [])
  assert.match(judgeApiFailure({ path: '/a', shellVisible: false, text: '', pageErrors: [] })[0], /blank or no app shell/)
  assert.match(judgeApiFailure({ path: '/a', shellVisible: true, text: 'rows', pageErrors: ['TypeError: x is undefined'] })[0], /page error/)
})

test('after the session is cleared the admin must send the person to sign-in', () => {
  assert.deepEqual(judgeSessionExpiry({ path: '/a', landedOn: 'https://x/auth/sign-in?redirect=/a' }), [])
  assert.match(judgeSessionExpiry({ path: '/a', landedOn: 'https://x/a' })[0], /still open without a session/)
})

test('search probes cover a miss, case, spaces, a long word and special characters', () => {
  const names = SEARCH_PROBES.map((p) => p.name)
  for (const n of ['no-match', 'upper-case', 'spaces-only', 'long', 'special-chars']) assert.ok(names.includes(n), n)
})

test('pathsForLabels maps sidebar labels to routes, skipping unknown labels and routes with parameters', () => {
  const routes = { Dashboard: '/dashboard', 'User list': '/users/list-users', Detail: '/x/:id' }
  assert.deepEqual(pathsForLabels(['Dashboard', 'User list', 'Detail', 'New'], routes), ['/dashboard', '/users/list-users'])
})

test('boundary values exist for each field kind and include the awkward ones', () => {
  assert.ok(FIELD_KINDS.includes('text') && FIELD_KINDS.includes('phone') && FIELD_KINDS.includes('number') && FIELD_KINDS.includes('email') && FIELD_KINDS.includes('pincode'))
  const text = boundaryValues('text', { maxLength: 50 }).map((v) => v.name)
  for (const n of ['empty', 'whitespace-only', 'leading-trailing-spaces', 'over-max-length', 'special-chars', 'html-like', 'emoji']) assert.ok(text.includes(n), n)
  assert.equal(boundaryValues('text', { maxLength: 50 }).find((v) => v.name === 'over-max-length').value.length, 51)
  const num = boundaryValues('number').map((v) => v.name)
  for (const n of ['negative', 'zero', 'decimal', 'huge']) assert.ok(num.includes(n), n)
  assert.throws(() => boundaryValues('nope'), /Unknown field kind/)
})

test('html-like input is only ever text to type: it contains no live script that could run in a tester browser', () => {
  const html = boundaryValues('text').find((v) => v.name === 'html-like').value
  assert.match(html, /<.*>/)
  assert.doesNotMatch(html, /<script|onerror|javascript:/i)
})

import { judgeSearchProbe } from '../src/admin/scenarios.mjs'
import { resolveArgs } from '../src/chains/args.mjs'

test('a search that should match nothing must not show rows; any probe must keep the page alive', () => {
  assert.deepEqual(judgeSearchProbe({ path: '/a', probe: { name: 'no-match' }, rowsAfter: 0, shellVisible: true, pageErrors: [] }), [])
  assert.match(judgeSearchProbe({ path: '/a', probe: { name: 'no-match' }, rowsAfter: 4, shellVisible: true, pageErrors: [] })[0], /matches nothing.*4 rows/)
  assert.match(judgeSearchProbe({ path: '/a', probe: { name: 'special-chars' }, rowsAfter: 0, shellVisible: false, pageErrors: [] })[0], /page broke/)
  assert.match(judgeSearchProbe({ path: '/a', probe: { name: 'long' }, rowsAfter: 0, shellVisible: true, pageErrors: ['boom'] })[0], /page error/)
})

test('{{visiblePaths}} is the routes for what THIS persona sees live, limited by nothing else', async () => {
  const ctx = { config: { city: {} }, persona: 'subAdmin', routes: { A: '/a', B: '/b', C: '/c/:id' }, state: { inventory: { personas: { subAdmin: { readable: true, labels: ['A', 'C', 'New'] }, superAdmin: { readable: true, labels: ['A', 'B'] } } } } }
  assert.deepEqual(await resolveArgs({ paths: '{{visiblePaths}}' }, ctx), { paths: ['/a'] })
  await assert.rejects(() => resolveArgs({ paths: '{{visiblePaths}}' }, { ...ctx, state: {} }), /sidebar was not read/)
})

import { collapseBlankPages } from '../src/admin/scenarios.mjs'

test('a search probe on a page with more than one search box is skipped (it cannot tell which table the box filters)', () => {
  assert.deepEqual(judgeSearchProbe({ path: '/a', probe: { name: 'no-match' }, rowsAfter: 10, shellVisible: true, pageErrors: [], boxCount: 2 }), [])
  assert.equal(judgeSearchProbe({ path: '/a', probe: { name: 'no-match' }, rowsAfter: 10, shellVisible: true, pageErrors: [], boxCount: 1 }).length, 1)
})

test('when every page is blank under API failure it is ONE finding, not one per page', () => {
  const one = (p) => `${p}: blank or no app shell when the API fails`
  assert.deepEqual(collapseBlankPages([one('/a'), one('/b'), one('/c')], 3), ['Every page (3 of 3 tried) is blank, with no app shell, when the API fails; first seen on /a'])
  assert.deepEqual(collapseBlankPages([one('/a')], 3), [one('/a')])
})

import { countDataRows } from '../src/admin/scenarios.mjs'

test('an empty-state row such as "No pickup orders found" is not a data row', () => {
  assert.equal(countDataRows(['No pickup orders found']), 0)
  assert.equal(countDataRows(['No data']), 0)
  assert.equal(countDataRows(['1 Fouziya fouziya@ecocrew.in', 'No records found']), 1)
  assert.equal(countDataRows([]), 0)
})

import { judgeFilterApply, hasSettledRows } from '../src/admin/scenarios.mjs'

const base = { path: '/p', filter: 'Payment status', option: 'Pending', before: 6, after: 2, shellVisible: true, pageErrors: [], shown: true }

test('a filter that narrows the list, keeps the page alive and shows its choice is fine', () => {
  assert.deepEqual(judgeFilterApply(base), [])
  assert.deepEqual(judgeFilterApply({ ...base, after: 0 }), [], 'an empty result is a valid filter result')
  assert.deepEqual(judgeFilterApply({ ...base, before: 0, after: 0 }), [])
  assert.match(judgeFilterApply({ ...base, before: 0, after: 1 })[0], /1 rows, more than the 0 before/, 'a filter that finds rows in an empty list is inconsistent')
})

test('a filter that adds rows, breaks the page, throws or does not show its choice is a problem', () => {
  assert.match(judgeFilterApply({ ...base, after: 9 })[0], /Payment status = Pending.*9 rows.*6/)
  assert.match(judgeFilterApply({ ...base, shellVisible: false })[0], /page broke/)
  assert.match(judgeFilterApply({ ...base, pageErrors: ['boom'] })[0], /page error/)
  assert.match(judgeFilterApply({ ...base, shown: false })[0], /does not show the choice/)
})

test('skeleton rows (blank cells) are not a settled list; real rows or an empty-state row are', () => {
  assert.equal(hasSettledRows(['', '', '']), false)
  assert.equal(hasSettledRows([]), false)
  assert.equal(hasSettledRows(['1 Anita Rao']), true)
  assert.equal(hasSettledRows(['No pickup orders found']), true)
})

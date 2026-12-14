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
  assert.equal(countDataRows(['1 Fouziya fouziya@example.com', 'No records found']), 1)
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

import { judgeTitle, judgeSidebarHighlight, judgeHistory, labelsForPath } from '../src/admin/scenarios.mjs'

test('labelsForPath lists every sidebar label that points at a route', () => {
  assert.deepEqual(labelsForPath('/dashboard', { Dashboard: '/dashboard', 'All details': '/dashboard', City: '/master-directory/city' }), ['Dashboard', 'All details'])
  assert.deepEqual(labelsForPath('/nowhere', { City: '/master-directory/city' }), [])
})

test('judgeTitle: a page needs a title', () => {
  assert.deepEqual(judgeTitle({ path: '/a', title: 'ecocrew' }), [])
  assert.match(judgeTitle({ path: '/a', title: '  ' })[0], /^\/a: the page has no title$/)
})

test('judgeSidebarHighlight: the highlighted item must be the page the route belongs to', () => {
  assert.deepEqual(judgeSidebarHighlight({ path: '/c', activeLabels: ['City'], expectedLabels: ['City'] }), [])
  assert.deepEqual(judgeSidebarHighlight({ path: '/d', activeLabels: ['All details'], expectedLabels: ['Dashboard', 'All details'] }), [])
  assert.match(judgeSidebarHighlight({ path: '/c', activeLabels: ['Warehouse'], expectedLabels: ['City'] })[0], /highlights "Warehouse" but this is City/)
  assert.match(judgeSidebarHighlight({ path: '/c', activeLabels: [], expectedLabels: ['City'] })[0], /no sidebar item is highlighted/)
  assert.deepEqual(judgeSidebarHighlight({ path: '/x', activeLabels: [], expectedLabels: [] }), [], 'a route the sidebar does not list cannot be judged')
})

test('judgeHistory: Back returns to the page before, Forward to the page after, and both still show the app', () => {
  const ok = { from: '/a', to: '/b', backPath: '/a', backShell: true, forwardPath: '/b', forwardShell: true }
  assert.deepEqual(judgeHistory(ok), [])
  assert.match(judgeHistory({ ...ok, backPath: '/b' })[0], /Back from \/b went to \/b, not \/a/)
  assert.match(judgeHistory({ ...ok, forwardPath: '/a' })[0], /Forward went to \/a, not \/b/)
  assert.match(judgeHistory({ ...ok, backShell: false })[0], /blank after Back/)
  assert.match(judgeHistory({ ...ok, forwardShell: false })[0], /blank after Forward/)
})

import { judgeLabels, judgeKeyboard } from '../src/admin/scenarios.mjs'

test('judgeLabels: every visible input needs a name a screen reader can announce', () => {
  assert.deepEqual(judgeLabels({ path: '/a', unlabelled: [] }), [])
  const out = judgeLabels({ path: '/a', unlabelled: ['input[type=text] near "Amount"', 'textarea'] })
  assert.equal(out.length, 1, 'one problem per page, not per input')
  assert.match(out[0], /^\/a: 2 inputs have no label, placeholder or aria-label: input\[type=text\] near "Amount"; textarea$/)
  assert.match(judgeLabels({ path: '/a', unlabelled: ['x'] })[0], /1 input has no label/)
})

test('judgeKeyboard: Tab must move through the page when it has controls', () => {
  assert.deepEqual(judgeKeyboard({ path: '/a', controls: 12, reached: 6 }), [])
  assert.deepEqual(judgeKeyboard({ path: '/a', controls: 0, reached: 0 }), [])
  assert.match(judgeKeyboard({ path: '/a', controls: 12, reached: 1 })[0], /^\/a: pressing Tab reached 1 of 12 controls/)
  assert.deepEqual(judgeKeyboard({ path: '/a', controls: 2, reached: 2 }), [], 'a page with only two controls needs only those two')
})

import { evalAfterNavigation } from '../src/admin/scenarios.mjs'

test('evalAfterNavigation retries when the page navigates mid-read, and rethrows anything else', async () => {
  let calls = 0
  const page = { evaluate: async () => { if (++calls < 3) throw new Error('page.evaluate: Execution context was destroyed, most likely because of a navigation'); return 'rows' }, waitForTimeout: async () => {} }
  assert.equal(await evalAfterNavigation(page, () => 1), 'rows')
  assert.equal(calls, 3)
  const broken = { evaluate: async () => { throw new Error('boom') }, waitForTimeout: async () => {} }
  await assert.rejects(() => evalAfterNavigation(broken, () => 1), /boom/)
  const always = { evaluate: async () => { throw new Error('Execution context was destroyed') }, waitForTimeout: async () => {} }
  await assert.rejects(() => evalAfterNavigation(always, () => 1, { tries: 2 }), /Execution context was destroyed/)
})

import { checkSessionExpiry } from '../src/admin/scenarios.mjs'
test('the session-expiry check uses a spare signed-out page and never signs the run out', async () => {
  let closed = false
  const spare = { page: { url: () => 'https://a.test/auth/sign-in', goto: async () => {}, waitForTimeout: async () => {} }, close: async () => { closed = true } }
  const main = { baseUrl: 'https://a.test', signedOutPage: async () => spare, context: { clearCookies: () => { throw new Error('must not clear the run cookies') } }, ensureLoggedIn: () => { throw new Error('must not sign in again') } }
  assert.deepEqual(await checkSessionExpiry(main, ['/users', '/orders']), [])
  assert.ok(closed)
})

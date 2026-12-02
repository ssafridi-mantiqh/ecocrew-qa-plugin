import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { pickSearchTerm, checkListBasics } from '../src/chains/listcheck.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'

test('pickSearchTerm takes the first word of 4+ letters from the first row, skipping numbers and money', () => {
  assert.equal(pickSearchTerm([['1', 'Rayachoti Traders', '₹ 40', '9876543210']]), 'Rayachoti')
  assert.equal(pickSearchTerm([['1', '', '₹ 40', '9876543210', 'sameer']]), 'sameer')
  assert.equal(pickSearchTerm([['1', '12', '₹ 5']]), null)
  assert.equal(pickSearchTerm([]), null)
})

function fakeList({ pages, search = true, pageTwoSame = false, searchFindsNothing = false, noTable = false }) {
  let pageNo = 0
  let query = ''
  const page = {
    waitForTimeout: async () => {},
    waitForSelector: async () => { if (noTable) throw new Error('timeout') },
    url: () => 'x',
    keyboard: { press: async () => {} },
    locator: () => ({ count: async () => (search ? 1 : 0), first: () => ({ fill: async (v) => { query = v }, clear: async () => { query = '' } }) }),
    evaluate: async (fn) => {
      if (fn.name === 'CLICK_NEXT') { if (pageNo < pages.length - 1) { pageNo++; return true } return false }
      if (fn.name === 'LIST_ROWS') {
        if (query && searchFindsNothing) return []
        const rows = pages[pageTwoSame ? 0 : pageNo]
        return query ? rows.filter((r) => r.join(' ').includes(query)) : rows
      }
      if (fn.name === 'HAS_EMPTY_STATE') return false
      return null
    }
  }
  return { goto: async () => { pageNo = 0; query = '' }, page }
}
const P1 = [['1', 'Alpha Traders'], ['2', 'Bravo Metals']]
const P2 = [['3', 'Charlie Papers']]

test('checkListBasics returns no problems when paging changes the rows and searching finds the term', async () => {
  assert.deepEqual(await checkListBasics(fakeList({ pages: [P1, P2] }), '/x'), [])
})

test('checkListBasics reports a second page that shows the same rows as the first', async () => {
  const p = await checkListBasics(fakeList({ pages: [P1, P2], pageTwoSame: true }), '/x')
  assert.ok(p.some((m) => /page 2 shows the same rows/i.test(m)))
})

test('checkListBasics reports a search for a value that exists but finds nothing', async () => {
  const p = await checkListBasics(fakeList({ pages: [P1], searchFindsNothing: true }), '/x')
  assert.ok(p.some((m) => /search for "Alpha" found nothing/i.test(m)))
})

test('checkListBasics reports a page with neither a table nor an empty state', async () => {
  const p = await checkListBasics(fakeList({ pages: [P1], noTable: true }), '/x')
  assert.ok(p.some((m) => /no table or empty state/i.test(m)))
})

test('checkListBasics does not fail a list that has no search box or only one page', async () => {
  assert.deepEqual(await checkListBasics(fakeList({ pages: [P1], search: false }), '/x'), [])
})

test('the list smoke chain ships and validates against the real vocabulary', () => {
  const chains = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
  assert.ok(chains.some((c) => c.id === 'list-pages-basics'))
})

test('checkListBasics counts what it actually exercised: pages, pages with rows, second pages opened and searches run', async () => {
  const stats = { pages: 0, withRows: 0, paged: 0, searched: 0 }
  await checkListBasics(fakeList({ pages: [P1, P2] }), '/a', stats)
  await checkListBasics(fakeList({ pages: [P1], search: false }), '/b', stats)
  assert.deepEqual(stats, { pages: 2, withRows: 2, paged: 1, searched: 1 })
})

test('checkListBasics signs in again and retries once when the session has expired mid-run', async () => {
  const s = fakeList({ pages: [P1] })
  const goto = s.goto
  let first = true
  let logins = 0
  s.goto = async (p) => { if (first) { first = false; throw Object.assign(new Error('Signed out'), { code: 'AUTH' }) } return goto(p) }
  s.ensureLoggedIn = async () => { logins++ }
  assert.deepEqual(await checkListBasics(s, '/x'), [])
  assert.equal(logins, 1)
})

test('checkListBasics reports "signed out" if the retry after signing in fails too', async () => {
  const s = fakeList({ pages: [P1] })
  s.goto = async () => { throw Object.assign(new Error('Signed out'), { code: 'AUTH' }) }
  s.ensureLoggedIn = async () => {}
  assert.deepEqual(await checkListBasics(s, '/x'), ['/x: signed out'])
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LIST_PAGES, classifySearch, summarizeFindings, parseTerm } from '../src/admin/diagnose.mjs'

test('parseTerm accepts --order or --phone and nothing else, and does not echo a malformed value into a command', () => {
  assert.deepEqual(parseTerm(['diagnose', '--phone', '9000000001']), { kind: 'phone', term: '9000000001' })
  assert.deepEqual(parseTerm(['diagnose', '--order', 'ECO-123']), { kind: 'order', term: 'ECO-123' })
  assert.throws(() => parseTerm(['diagnose']), /--order <id> or --phone <mobile>/)
  assert.throws(() => parseTerm(['diagnose', '--phone', '12']), /10-digit/)
  assert.throws(() => parseTerm(['diagnose', '--order', '']), /--order <id> or --phone/)
})

test('every list page a customer order can live on is searched: B2C and B2B, ongoing, completed and cancelled', () => {
  const names = LIST_PAGES.map((p) => p.status)
  for (const s of ['Ongoing', 'Completed', 'Cancelled']) assert.ok(names.filter((n) => n === s).length >= 2, s)
  assert.ok(LIST_PAGES.some((p) => p.kind === 'B2B') && LIST_PAGES.some((p) => p.kind === 'B2C'))
})

test('classifySearch: rows found, an empty-state row, or a list that never settled', () => {
  assert.deepEqual(classifySearch(['1 Anita 9000000001 Morning'], true), { found: 1, rows: ['1 Anita 9000000001 Morning'] })
  assert.deepEqual(classifySearch(['No pickup orders found'], true), { found: 0, rows: [] })
  assert.deepEqual(classifySearch([], false), { found: 0, rows: [], unsettled: true })
})

test('summarizeFindings gives a plain timeline: where it was found, where it was not, and what could not be read', () => {
  const lines = summarizeFindings({ kind: 'phone', term: '9000000001' }, [
    { city: 'Kadapa', kind: 'B2C', status: 'Ongoing', found: 0, rows: [] },
    { city: 'Kadapa', kind: 'B2C', status: 'Completed', found: 2, rows: ['1 Anita 9000000001 2026-12-02 Cash', '2 Anita 9000000001 2026-11-30 UPI'] },
    { city: 'Kadapa', kind: 'B2B', status: 'Cancelled', found: 0, rows: [], unsettled: true }
  ])
  const t = lines.join('\n')
  assert.match(t, /Kadapa B2C Completed: 2 match/)
  assert.match(t, /1 Anita 9000000001 2026-12-02 Cash/)
  assert.match(t, /Kadapa B2C Ongoing: no match/)
  assert.match(t, /Kadapa B2B Cancelled: could not be read/)
  assert.match(t, /Found in: Kadapa B2C Completed/)
})

test('nothing found anywhere says so and suggests the likely causes without inventing one', () => {
  const t = summarizeFindings({ kind: 'order', term: 'X1' }, [{ city: 'Kadapa', kind: 'B2C', status: 'Ongoing', found: 0, rows: [] }]).join('\n')
  assert.match(t, /Not found in any list searched/)
  assert.match(t, /another city|different city/i)
})

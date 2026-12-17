import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseExportHtml, parseCardTotals, judgeExport, toNumber } from '../src/admin/exportcheck.mjs'

const table = (rows) => `<html><body><table>${rows.map((r, i) => `<tr>${r.map((c) => `<${i ? 'td' : 'th'}>${c}</${i ? 'td' : 'th'}>`).join('')}</tr>`).join('')}</table></body></html>`
const MONTHLY = table([
  ['Month', 'Total no. of orders', 'Total orders value'],
  ['December', '1', '₹&nbsp;170.00'],
  ['November', '2', '₹&nbsp;160.00'],
  ['Total', '3', '₹&nbsp;330.00']
])

test('toNumber reads counts and rupee amounts with separators and non-breaking spaces', () => {
  assert.equal(toNumber('₹ 1,008.00'), 1008)
  assert.equal(toNumber('15'), 15)
  assert.equal(toNumber('0/0'), null)
  assert.equal(toNumber('Total'), null)
})

test('parseExportHtml returns headers, data rows and the Total row separately', () => {
  const t = parseExportHtml(MONTHLY)
  assert.deepEqual(t.headers, ['Month', 'Total no. of orders', 'Total orders value'])
  assert.equal(t.rows.length, 2)
  assert.deepEqual(t.total, ['Total', '3', '₹ 330.00'])
  assert.equal(parseExportHtml('not a table at all'), null)
})

test('a Total row that equals the sum of the rows is fine; one that does not is a problem', () => {
  assert.deepEqual(judgeExport({ widget: 'W', filename: 'a.xls', size: 900, table: parseExportHtml(MONTHLY) }), [])
  const bad = parseExportHtml(MONTHLY.replace('<td>3</td>', '<td>4</td>'))
  assert.match(judgeExport({ widget: 'W', filename: 'a.xls', size: 900, table: bad })[0], /W: column "Total no. of orders": Total row says 4 but the rows add up to 3/)
})

test('an empty file, a file that is not a table, or a header-only table with no total is reported precisely', () => {
  assert.match(judgeExport({ widget: 'W', filename: 'a.xls', size: 0, table: null })[0], /empty file/)
  assert.match(judgeExport({ widget: 'W', filename: 'a.xls', size: 500, table: null })[0], /no table/)
  assert.deepEqual(judgeExport({ widget: 'W', filename: 'a.xls', size: 500, table: parseExportHtml(table([['Month', 'Total']])) }), [], 'an empty export (header only) is a valid result')
})

test('card totals on screen must equal the export totals', () => {
  const card = parseCardTotals('B2B Refresh Export Total B2B orders : 3 Total orders value : ₹ 330.00')
  assert.deepEqual(card, { orders: 3, value: 330 })
  assert.deepEqual(judgeExport({ widget: 'W', filename: 'a.xls', size: 900, table: parseExportHtml(MONTHLY), card }), [])
  assert.match(judgeExport({ widget: 'W', filename: 'a.xls', size: 900, table: parseExportHtml(MONTHLY), card: { orders: 5, value: 330 } })[0], /screen shows 5 orders but the export totals 3/)
  assert.match(judgeExport({ widget: 'W', filename: 'a.xls', size: 900, table: parseExportHtml(MONTHLY), card: { orders: 3, value: 999 } })[0], /screen shows .*999.* but the export totals .*330/)
  assert.equal(parseCardTotals('Select warehouse 2026 Export'), null)
})

test('a file named .xls whose content is HTML is noted, not failed', () => {
  assert.deepEqual(judgeExport({ widget: 'W', filename: 'a.xls', size: 900, table: parseExportHtml(MONTHLY) }), [])
})

import { cardHasNoData } from '../src/admin/exportcheck.mjs'

test('a widget that says "No data" is recognised, so a silent Export button there is a note and not a failure', () => {
  assert.equal(cardHasNoData('Bulk Sales Refresh Select warehouse 2026 Export No data'), true)
  assert.equal(cardHasNoData('B2B Refresh Export Total B2B orders : 3 Total orders value : ₹ 330.00'), false)
  assert.equal(cardHasNoData(''), false)
})

test('a Total of rounded rupee rows may be a paisa off; a bigger gap or a wrong count is still a problem', () => {
  const judge = (rows, total) => judgeExport({ widget: 'W', filename: 'a.xls', size: 9, table: parseExportHtml(table([['Month', 'Cash'], ...rows.map((v, i) => [`m${i}`, v]), ['Total', total]])) })
  assert.deepEqual(judge(['₹ 10.11', '₹ 10.12'], '₹ 20.24'), []) // OBSERVED 2026-12-17: 2259.47 against rows adding up to 2259.46
  assert.equal(judge(['₹ 10.11', '₹ 10.12'], '₹ 20.30').length, 1)
  assert.equal(judge(['1', '2'], '4').length, 1)
})

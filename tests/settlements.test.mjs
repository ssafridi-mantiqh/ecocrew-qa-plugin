import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAmount, filterDate, judgePickupExpenses, judgePickupDateFilter, judgeAdminExpenseMonth, parseExpensesThisMonth, parseNgoPendingHeader, judgeNgoPayments, judgeReferrals, judgeWarehouseExpenses } from '../src/admin/settlements.mjs'

const row = (id, amount, status, date) => ({ ex_id: id, title: id, amount, ex_status: status, expense_date: `${date}T00:00:00.000Z` })

test('parseAmount reads plain numbers and rupee text with Indian grouping, and rejects the rest', () => {
  assert.equal(parseAmount(120), 120)
  assert.equal(parseAmount('₹ 5,73,524.00'), 573524)
  assert.equal(parseAmount('204195'), 204195)
  for (const bad of ['', 'abc', '1.2.3', null, undefined, NaN, Infinity, '12abc', {}]) assert.ok(Number.isNaN(parseAmount(bad)), String(bad))
})

test('filterDate gives the MM-DD-YYYY the pages send', () => {
  assert.equal(filterDate('2026-05-03'), '05-03-2026')
  assert.equal(filterDate('2026-12-31', 1), '01-01-2027')
})

test('pickup expense header totals must equal the rows by status', () => {
  const rows = [row('a', 100, 'pending', '2026-05-01'), row('b', 50, 'pending', '2026-05-02'), row('c', 20, 'approved', '2026-05-02')]
  assert.deepEqual(judgePickupExpenses({ pending: 150, approved: 20, total: 3, data: rows }), [])
  const bad = judgePickupExpenses({ pending: 140, approved: 20, total: 3, data: rows })
  assert.ok(bad.some((p) => /Pending amount shows ₹ 140.*₹ 150/.test(p)))
  assert.deepEqual(judgePickupExpenses({ pending: 0, approved: 0, total: 0, data: [] }), [])
})

test('pickup expenses flag an invalid amount, and skip the sum when not every row was read', () => {
  assert.ok(judgePickupExpenses({ pending: 0, approved: 0, total: 1, data: [row('a', 'x1', 'pending', '2026-05-01')] }).some((p) => /not a valid amount/.test(p)))
  assert.ok(judgePickupExpenses({ pending: 0, approved: 0, total: 1, data: [row('a', -5, 'pending', '2026-05-01')] }).some((p) => /negative/.test(p)))
  assert.deepEqual(judgePickupExpenses({ pending: 999, approved: 0, total: 5, data: [row('a', 1, 'pending', '2026-05-01')] }), [])
})

test('a pickup expense date filter must return exactly the rows in range with consistent totals', () => {
  const all = { pending: 160, approved: 0, total: 3, data: [row('a', 100, 'pending', '2026-05-01'), row('b', 50, 'pending', '2026-05-02'), row('c', 10, 'pending', '2026-06-01')] }
  const good = { pending: 150, approved: 0, total: 2, data: all.data.slice(0, 2) }
  assert.deepEqual(judgePickupDateFilter(all, good, '2026-05-01', '2026-05-31', 'x'), [])
  const leaky = { pending: 160, approved: 0, total: 3, data: all.data }
  assert.ok(judgePickupDateFilter(all, leaky, '2026-05-01', '2026-05-31', 'x').some((p) => /outside the range/.test(p)))
  const missing = { pending: 100, approved: 0, total: 1, data: all.data.slice(0, 1) }
  assert.ok(judgePickupDateFilter(all, missing, '2026-05-01', '2026-05-31', 'x').some((p) => /returned 1 row.*2 of the unfiltered/.test(p)))
  const wrongTotal = { pending: 1, approved: 0, total: 2, data: all.data.slice(0, 2) }
  assert.ok(judgePickupDateFilter(all, wrongTotal, '2026-05-01', '2026-05-31', 'x').some((p) => /Pending amount/.test(p)))
})

test('an admin expense month must hold its own dates, valid amounts, unique rows and add up to the total', () => {
  const r = (id, amt, date) => ({ ae_id: id, ae_title: id, ae_amount: amt, ae_expense_date: `${date}T00:00:00.000Z` })
  const rows = [r('a', 100, '2025-11-03'), r('b', 50, '2025-11-30')]
  assert.deepEqual(judgeAdminExpenseMonth(rows, 150, 11, 2025), [])
  assert.deepEqual(judgeAdminExpenseMonth([], null, 11, 2025), [])
  assert.ok(judgeAdminExpenseMonth(rows, 151, 11, 2025).some((p) => /shows ₹ 151.*₹ 150/.test(p)))
  assert.ok(judgeAdminExpenseMonth([...rows, r('c', 1, '2025-12-01')], 151, 11, 2025).some((p) => /outside the month filter/.test(p)))
  assert.ok(judgeAdminExpenseMonth([...rows, r('a', 100, '2025-11-03')], 250, 11, 2025).some((p) => /more than once/.test(p)))
  assert.ok(judgeAdminExpenseMonth([r('a', 'ten', '2025-11-03')], 0, 11, 2025).some((p) => /not a valid amount/.test(p)))
})

test('the page headers are read from their text', () => {
  assert.equal(parseExpensesThisMonth('Admin Expenses\n Expenses this month : ₹ 1,186,686\nFilter'), 1186686)
  assert.equal(parseExpensesThisMonth('nothing'), null)
  assert.equal(parseNgoPendingHeader('NGO payments\nPending :- ₹ 5,73,524.00\nSl No.'), 573524)
  assert.equal(parseNgoPendingHeader('nothing'), null)
})

test('NGO payments: Pending figure equals the rows, each row adds up, and the page matches the API', () => {
  const ngo = (n, paid, pending) => ({ n_name: n, paid, pending: String(pending), total: String(paid + pending) })
  const body = { Kpi: 300, total: 2, data: [ngo('A', 10, 100), ngo('B', 5, 200)] }
  assert.deepEqual(judgeNgoPayments(body, { headerPending: 300, shown: [['A', '10.00', '100.00'], ['B', '5.00', '200.00']] }), [])
  assert.ok(judgeNgoPayments({ ...body, Kpi: 299 }).some((p) => /Pending figure is ₹ 299.*₹ 300/.test(p)))
  assert.ok(judgeNgoPayments(body, { headerPending: 250 }).some((p) => /header shows Pending ₹ 250/.test(p)))
  assert.ok(judgeNgoPayments({ ...body, data: [{ ...ngo('A', 10, 100), total: '999' }, ngo('B', 5, 200)] }).some((p) => /total of "A"/.test(p)))
  assert.ok(judgeNgoPayments({ ...body, data: [ngo('A', 10, 100), ngo('A', 5, 200)] }).some((p) => /more than once/.test(p)))
  assert.ok(judgeNgoPayments(body, { shown: [['A', '11.00', '100.00']] }).some((p) => /shows paid 11.00/.test(p)))
  assert.ok(judgeNgoPayments(body, { shown: [['Z', '1', '1']] }).some((p) => /"Z" but the API does not/.test(p)))
  assert.ok(judgeNgoPayments({ Kpi: 0, total: 1, data: [{ n_name: 'A', paid: 'x', pending: '1', total: '1' }] }).some((p) => /paid of "A".*not a valid/.test(p)))
})

test('referrals: valid amounts, dates and statuses, and unique ids across both lists', () => {
  const ref = (id, extra = {}) => ({ id, name: id, amount: 50, balance: 0, date: '2026-10-18T09:14:09.653Z', status: 'payout_processed', ...extra })
  const ok = { requested: { rows: [], total: '0' }, completed: { rows: [ref('a'), ref('b')], total: '2' } }
  assert.deepEqual(judgeReferrals(ok), [])
  assert.ok(judgeReferrals({ ...ok, completed: { rows: [ref('a')], total: '2' } }).some((p) => /total 2 but 1 row/.test(p)))
  assert.ok(judgeReferrals({ ...ok, completed: { rows: [ref('a', { amount: 'n/a' })], total: '1' } }).some((p) => /not a valid amount/.test(p)))
  assert.ok(judgeReferrals({ ...ok, completed: { rows: [ref('a', { date: 'soon' })], total: '1' } }).some((p) => /invalid date/.test(p)))
  assert.ok(judgeReferrals({ ...ok, completed: { rows: [ref('a', { status: '' })], total: '1' } }).some((p) => /no status/.test(p)))
  assert.ok(judgeReferrals({ requested: { rows: [ref('a')], total: '1' }, completed: ok.completed }).some((p) => /both Requested and Completed/.test(p)))
  assert.ok(judgeReferrals({ requested: { rows: [], total: '0' }, completed: { rows: [ref('a'), ref('a')], total: '2' } }).some((p) => /more than once/.test(p)))
})

test('Warehouse expenses: the sidebar link must be a real settlements path and the page must open', () => {
  assert.deepEqual(judgeWarehouseExpenses({ href: '/settlements/list-warehouse-expenses', text: 'Warehouse Expenses\nSl no', amounts: ['₹ 1,200'] }), [])
  const broken = judgeWarehouseExpenses({ href: '/o warehouse has been assigned. Please switch city.settlements/list-warehouse-expenses', text: 'You have not been granted access to /x!' })
  assert.ok(broken.some((p) => /not a \/settlements\/ page path/.test(p)))
  assert.ok(broken.some((p) => /instead of the list/.test(p)))
  assert.ok(judgeWarehouseExpenses({ href: null }).some((p) => /no "Warehouse expenses" link/.test(p)))
  assert.ok(judgeWarehouseExpenses({ href: '/settlements/x', text: 'ok', amounts: ['₹ abc'] }).some((p) => /not a valid amount/.test(p)))
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgeEcoTabs, judgeEcoDetail, judgeCancelReasons, judgeCancelTable, ECO_TABS } from '../src/admin/ecostore.mjs'

const item = (id, status, name = 'Asha', mobile = '9000000001') => ({ id, status, qty: 1, user: { name, mobile }, product: { name: 'Bowl' }, deliveryExecutive: { name: 'Naveed' } })
const row = (it, label) => ['1', it.user.name, it.user.mobile, '01-01-2025', 'Naveed', '99', label, 'View']
const tab = (status, items, label, total = items.length) => ({ status, total, items, ui: { rows: items.map((i) => row(i, label)), pages: 1 } })

test('consistent tabs have no problems', () => {
  assert.deepEqual(judgeEcoTabs([tab('executive_assigned', [item('a', 'executive_assigned')], 'Assigned'), tab('order_delivered', [item('b', 'order_delivered')], 'Delivered'), tab('cancelled', [], '')]), [])
})

test('a dash in the table stands for a missing name', () => {
  const t = tab('cancelled', [item('n', 'cancelled', '')], 'Cancelled')
  t.ui.rows[0][1] = '-'
  assert.deepEqual(judgeEcoTabs([t]), [])
})

test('an order of another status, on two tabs, or listed twice is reported', () => {
  const p = judgeEcoTabs([
    tab('executive_assigned', [item('a', 'order_delivered'), item('a', 'order_delivered')], 'Assigned'),
    tab('order_delivered', [item('a', 'order_delivered')], 'Delivered')
  ])
  assert.ok(p.some((m) => /order a has status "order_delivered".*should not be on this tab/.test(m)))
  assert.ok(p.some((m) => /listed twice/.test(m)))
  assert.ok(p.some((m) => /both executive_assigned and order_delivered/.test(m)))
})

test('total, row count, table content, status labels and pager are checked', () => {
  const t = tab('cancelled', [item('a', 'cancelled')], 'Cancelled', 250)
  t.ui.rows[0][1] = 'Someone Else'
  const p = judgeEcoTabs([t, tab('executive_assigned', [item('b', 'executive_assigned')], 'Cancelled')])
  assert.ok(p.some((m) => /total is 250 but the first page has 1/.test(m)))
  assert.ok(p.some((m) => /shows customer "Someone Else"/.test(m)))
  assert.ok(p.some((m) => /same status label "Cancelled"/.test(m)))
  const many = Array.from({ length: 100 }, (_, i) => item(`x${i}`, 'cancelled'))
  const big = tab('cancelled', many, 'Cancelled', 263)
  assert.ok(judgeEcoTabs([big]).some((m) => /need 3 pages but the pager shows 1/.test(m)))
  big.ui.pages = 3
  assert.deepEqual(judgeEcoTabs([big]), [])
})

const detail = (it) => ({ order_id: it.id, order_status: it.status, user_name: it.user.name, user_mobile: it.user.mobile, product_name: 'Bowl', delivery_name: 'Naveed', order_qty: 1, c_reason: null })
const tabOf = (s) => ECO_TABS.find((t) => t.status === s)

test('judgeEcoDetail passes a matching order and flags each disagreement', () => {
  const it = item('a', 'executive_assigned')
  const page = { name: 'Asha', mobile: '9000000001', activeStep: 'Delivery executive assigned', text: '' }
  assert.deepEqual(judgeEcoDetail(it, detail(it), page, tabOf('executive_assigned')), [])
  const bad = judgeEcoDetail(it, { ...detail(it), order_status: 'cancelled', user_mobile: '1', delivery_name: null }, { ...page, name: 'X', activeStep: 'Order placed' }, tabOf('executive_assigned'))
  for (const re of [/details say "cancelled"/, /list mobile/, /delivery executive/, /page shows customer/, /highlights "Order placed"/]) assert.ok(bad.some((m) => re.test(m)), String(re))
  assert.ok(judgeEcoDetail(it, { ...detail(it), order_id: 'z' }, page, tabOf('executive_assigned'))[0].includes('different order'))
})

test('a cancelled order page must say it is cancelled and show the reason', () => {
  const it = item('c', 'cancelled')
  const d = { ...detail(it), c_reason: 'Admin store reasons' }
  const ok = { name: 'Asha', mobile: '9000000001', activeStep: null, text: 'Order got cancelled | Cancellation reason :- Admin store reasons' }
  assert.deepEqual(judgeEcoDetail(it, d, ok, tabOf('cancelled')), [])
  const bad = judgeEcoDetail(it, d, { ...ok, text: 'Order placed' }, tabOf('cancelled'))
  assert.equal(bad.length, 2)
})

test('judgeCancelReasons flags empty, blank, deleted, duplicate, wrong-role and all-inactive lists', () => {
  const r = (reason, extra = {}) => ({ id: reason, reason, role: 'admin', active: true, is_deleted: false, ...extra })
  assert.deepEqual(judgeCancelReasons([r('Out of stock'), r('Damaged')], 'admin'), [])
  assert.ok(judgeCancelReasons([], 'user')[0].includes('no user cancel reasons'))
  assert.ok(judgeCancelReasons(null, 'admin')[0].includes('no admin cancel reasons'))
  const p = judgeCancelReasons([r('Damaged'), r(' damaged  '), r('  '), r('Old', { is_deleted: true }), r('Other', { role: 'user' })], 'admin')
  for (const re of [/more than once/, /blank/, /deleted/, /belongs to role user/]) assert.ok(p.some((m) => re.test(m)), String(re))
  assert.ok(judgeCancelReasons([r('A', { active: false })], 'admin').some((m) => /inactive/.test(m)))
})

test('judgeCancelTable compares the table with the API ignoring order and deleted entries', () => {
  const list = [{ reason: 'B' }, { reason: 'A' }, { reason: 'Gone', is_deleted: true }]
  assert.deepEqual(judgeCancelTable(list, ['A', 'B'], 'admin'), [])
  assert.ok(judgeCancelTable(list, ['A'], 'admin')[0].includes('shows 1'))
})

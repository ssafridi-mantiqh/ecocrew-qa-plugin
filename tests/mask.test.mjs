import test from 'node:test'
import assert from 'node:assert/strict'
import { maskEmail, maskName, maskPersonal, maskPhone } from '../src/mask.mjs'
import { renderReport } from '../src/report.mjs'
import { renderHtmlReport } from '../src/report-html.mjs'
import { buildBugRows } from '../src/bug-report.mjs'

test('maskPhone keeps the last 4 digits whatever the prefix or spacing', () => {
  for (const v of ['9876543210', '+91 98765 43210', '+919876543210', '098765-43210']) assert.equal(maskPhone(v), 'xxxxxx3210')
})

test('maskEmail keeps the first letter and the domain, and QA addresses whole', () => {
  assert.equal(maskEmail('ramesh.k@mail.test'), 'r***@mail.test')
  assert.equal(maskEmail('qa-manager-9000000001@example.com'), 'qa-manager-9000000001@example.com')
  assert.equal(maskEmail('qa.tester@ecocrew.in'), 'qa.tester@ecocrew.in')
})

test('maskName gives initials; QA names and blank cells stay', () => {
  assert.equal(maskName('Ramesh Kumar'), 'R. K.')
  assert.equal(maskName('  priya  '), 'P.')
  assert.equal(maskName('QA-run1-Exec'), 'QA-run1-Exec')
  assert.equal(maskName('--'), '--')
})

test('maskPersonal masks mobiles in any finding but leaves ids, dates, amounts and last-4 notes alone', () => {
  assert.equal(maskPersonal('Outward client Acme: list mobile 9876543210, detail +91 98765 43211'), 'Outward client Acme: list mobile xxxxxx3210, detail xxxxxx3211')
  const untouched = [
    'run-20261219071308-abc123',
    'order 812f334c-e29e-40c4-aaa0-8ba458da9305',
    'User 1a2b3c4d: /user/:id has mobile ending 3210 but the list has 3211',
    'stock 1234567 kg on 2026-12-19 at 07:13:08',
    'total ₹ 12,345.50',
    'took 1734592388123 ms'
  ]
  for (const t of untouched) assert.equal(maskPersonal(t), t)
})

test('maskPersonal masks both sides of a name comparison, not product or mode names', () => {
  assert.equal(maskPersonal('User 1a2b3c4d: the table shows name "Ramesh Kumar" but the API has "Suresh Rao"'), 'User 1a2b3c4d: the table shows name "R. K." but the API has "S. R."')
  assert.equal(maskPersonal('Completed order o1: the table shows user "Anita Shah" but the API has "-"'), 'Completed order o1: the table shows user "A. S." but the API has "-"')
  assert.equal(maskPersonal('vendor_order_placed row 3: shows customer "Meena Iyer" but the order\'s customer is "Meena  Iyer"'), 'vendor_order_placed row 3: shows customer "M. I. (1)" but the order\'s customer is "M. I. (2)"', 'two spellings with the same initials are numbered')
  assert.equal(maskPersonal('Vehicle KA01: list executive "Ravi T 9876543210", detail "Ravi T"'), 'Vehicle KA01: list executive "R. T. xxxxxx3210", detail "R. T."')
  assert.equal(maskPersonal('Products: the form shows name "Steel bottle"'), 'Products: the form shows name "Steel bottle"', 'a product name is not a person')
  assert.equal(maskPersonal('Payment mode "UPI" should be ON but the list shows OFF'), 'Payment mode "UPI" should be ON but the list shows OFF')
  assert.equal(maskPersonal('Manager name: entered "QA-run1-Mgr", the list shows "Kiran Das"; manager "QA-run1-Mgr" found'), 'Manager name: entered "QA-run1-Mgr", the list shows "K. D."; manager "QA-run1-Mgr" found')
})

test('maskPersonal masks names only within their own finding', () => {
  const t = 'User ab: the profile shows name "Ramesh Kumar" but the list has "Ramesh"; Brand name : "Green Co"'
  assert.equal(maskPersonal(t), 'User ab: the profile shows name "R. K." but the list has "R."; Brand name : "Green Co"')
})

const state = () => ({
  runId: 'run-1-aa',
  startedAt: '2026-12-19T00:00:00Z',
  config: { city: { name: 'Bengaluru' }, env: { adminUrl: 'https://x.sandbox.in' } },
  values: {},
  differences: [{ step: 'b2c-lists', messages: ['Ongoing order o1: the table shows user "Anita Shah" but the API has "Anita S"'] }],
  steps: [{ id: 'ecostore-order-details-match-list:1', title: 'Eco store order details', status: 'fail', label: 'VERIFIED', detail: 'Current order 7: list mobile "9876543210" but details "9876543211"; list customer "Meena Iyer" but details "Meena"', evidence: [] }],
  chainMeta: [{ id: 'ecostore-order-details-match-list', connects: ['ecostore'] }]
})

test('report.md, report.html and bugs.csv rows carry no full mobile or name', () => {
  const md = renderReport(state())
  const html = renderHtmlReport(state())
  const rows = buildBugRows({ state: state() })
  for (const out of [md, html, JSON.stringify(rows)]) {
    assert.doesNotMatch(out, /9876543210|9876543211|Anita|Meena/)
    assert.match(out, /xxxxxx3210/)
    assert.match(out, /M\. I\./)
  }
})

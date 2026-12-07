import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgeDrives, judgeDriveTable, istDateTime, judgeOffers, judgeOfferTable } from '../src/admin/master-lists.mjs'

const d = (over) => ({ id: 'd1', name: 'Bgm2', startDate: '2026-12-11', endDate: '2026-12-12', deleted: false, area: { name: 'Bgm2-group', deleted: false }, ...over })

test('judgeDrives: the live Belagavi drives pass; bad dates, a missing or deleted group, a deleted drive fail', () => {
  assert.deepEqual(judgeDrives('Belagavi', [d(), d({ id: 'd2', name: 'Bgm-drive-1', startDate: '2026-12-04', endDate: '2026-12-07' })]), [])
  assert.deepEqual(judgeDrives('Belagavi', [d({ startDate: '2026-12-13' }), d({ id: 'd2', name: ' ', area: null, deleted: true }), d({ id: 'd3', name: 'X', area: { name: 'G', deleted: true } })]), [
    'Drive "Bgm2" (Belagavi) ends 2026-12-12 before it starts 2026-12-13',
    'Drive d2 (Belagavi) has no name',
    'Drive d2 (Belagavi) has no group',
    'Drive d2 (Belagavi) is deleted but listed',
    'Drive "X" (Belagavi) belongs to group "G", which is deleted'
  ])
})

test('judgeDriveTable: the Drives table shows the API page (name, group)', () => {
  assert.deepEqual(judgeDriveTable([d()], [['Bgm2', 'Bgm2-group', '11-12-2026', '12-12-2026', 'Active', '']]), [])
  assert.deepEqual(judgeDriveTable([d()], [['Bgm2', 'Other', '', '', '', '']]), ['Drive "Bgm2": the table shows group "Other" but the API has "Bgm2-group"'])
})

test('istDateTime prints an API time the way the Festive offers table does (IST)', () => {
  assert.equal(istDateTime('2023-11-05T00:00:00.954Z'), '05-11-2023, 05:30 AM')
  assert.equal(istDateTime('2023-11-21T05:30:00.000Z'), '21-11-2023, 11:00 AM')
  assert.equal(istDateTime('2026-11-14T18:29:59.999Z'), '14-11-2026, 11:59 PM')
})

const o = (over) => ({ of_id: 'o1', of_title: 'Diwali', of_from: '2026-12-01T00:00:00Z', of_to: '2026-12-20T00:00:00Z', of_order_value: 500, of_offer_cashback: 100, of_active: true, of_status: 'running', of_priority: 1, ...over })
const now = new Date('2026-12-07T00:00:00Z')

test('judgeOffers: status follows the dates for every offer; value rules and overlaps only for active offers', () => {
  assert.deepEqual(judgeOffers([o(), o({ of_id: 'o2', of_title: 'test', of_to: '2026-11-14T18:29:59Z', of_from: '2026-11-13T18:30:00Z', of_status: 'expired', of_active: false, of_offer_cashback: 700, of_order_value: 600 })], now), [])
  assert.deepEqual(judgeOffers([o({ of_title: 'test', of_to: '2026-11-14T18:29:59Z', of_from: '2026-11-13T18:30:00Z', of_active: false })], now), ['Offer "test" ended 2026-11-14 but its status is still "running"'])
  assert.deepEqual(judgeOffers([o({ of_offer_cashback: 600 }), o({ of_id: 'o2', of_title: 'Other', of_from: '2026-12-10T00:00:00Z' })], now), [
    'Active offer "Diwali" gives ₹600 cashback on a ₹500 order (more than the order)',
    'Active offers "Diwali" and "Other" overlap in dates with the same priority 1'
  ])
})

test('judgeOfferTable: the Festive offers table shows the API page', () => {
  const api = [o({ of_from: '2023-11-05T00:00:00.954Z', of_to: '2023-11-21T05:30:00.000Z', of_active: false })]
  assert.deepEqual(judgeOfferTable(api, [['1', 'Diwali', '05-11-2023, 05:30 AM', '21-11-2023, 11:00 AM', '₹500', '₹100', 'OFF', 'View']]), [])
  assert.deepEqual(judgeOfferTable(api, [['1', 'Diwali', '05-11-2023, 05:30 AM', '21-11-2023, 11:00 AM', '₹50', '₹100', 'ON', 'View']]), [
    'Offer "Diwali": the table shows order value "₹50" but the API has "₹500"',
    'Offer "Diwali": the table shows ON but the API says inactive'
  ])
})

import { judgeFaqs, judgeFaqTables, rupees, judgeLedger, judgeLedgerTable, judgeLedgerPage } from '../src/admin/master-lists.mjs'

const cat = (id, label, status = true) => ({ id, label, status })
const faq = (id, question, c, over) => ({ id, question, answer: 'Yes.', categoryId: c.id, faqCategory: c, ...over })
const pay = cat('c1', 'Payments & Rewards'); const book = cat('c2', 'Booking an order')

test('judgeFaqs: FAQs have text and a listed category, no repeated question, unique labels, the dropdown offers the active categories', () => {
  assert.deepEqual(judgeFaqs({ faqs: [faq('f1', 'How do I pay?', pay), faq('f2', 'How to book?', book)], categories: [pay, book, cat('c3', 'Old', false)], dropdown: [{ id: 'c1', label: pay.label }, { id: 'c2', label: book.label }] }), [])
  assert.deepEqual(judgeFaqs({ faqs: [faq('f1', 'How do I pay?', pay, { answer: ' ' }), faq('f2', 'how do i  pay?', pay), faq('f3', 'Gone?', cat('c9', 'Gone')), faq('f4', 'Mixed?', pay, { categoryId: 'c2' })], categories: [pay, book, cat('c4', 'Booking an order')], dropdown: [{ id: 'c1', label: pay.label }] }), [
    'FAQ "How do I pay?" has no answer',
    'FAQ "how do i  pay?" repeats another question',
    'FAQ "Gone?" is in category "Gone", which is not on the Categories tab',
    'FAQ "Mixed?" has categoryId c2 but its category is c1',
    'FAQ category label "Booking an order" is used twice',
    'The FAQ form\'s category list misses active category "Booking an order"'
  ])
})

test('judgeFaqTables: the Categories and FAQs tables show their API pages', () => {
  assert.deepEqual(judgeFaqTables([pay], [['1', 'Payments & Rewards', 'ON', '']], [faq('f1', 'How do I pay?', pay)], [['', '1', 'How do I pay?', 'Payments & Rewards', '']]), [])
  assert.deepEqual(judgeFaqTables([pay], [['1', 'Payments & Rewards', 'OFF', '']], [faq('f1', 'How do I pay?', pay)], [['', '1', 'Other?', 'Payments & Rewards', '']]), [
    'FAQ category "Payments & Rewards": the table shows OFF but the API says on',
    'FAQs table row 1 shows "Other?" but the API has "How do I pay?"'
  ])
})

test('rupees prints amounts like the ledger pages (Indian grouping, two decimals)', () => {
  assert.equal(rupees(-2441), '₹ -2,441.00')
  assert.equal(rupees(0), '₹ 0.00')
  assert.equal(rupees(142302.5), '₹ 1,42,302.50')
})

const e = (status, amount) => ({ id: `${status}${amount}`, status, amount, transactionDate: '2026-12-04T14:14:00Z' })

test('judgeLedger: list balance = holder balance = credits less debits, total = entries, only debit/credit with amounts above 0', () => {
  assert.deepEqual(judgeLedger({ id: 'h', name: 'ecocrew', balance: -200 }, { accHolder: { balance: -200 }, total: 2, ledger: [e('debit', 400), e('credit', 200)] }), [])
  assert.deepEqual(judgeLedger({ id: 'h', name: 'ecocrew', balance: -100 }, { accHolder: { balance: -200 }, total: 3, ledger: [e('debit', 400), e('refund', 0)] }), [
    'Ledger "ecocrew": the list shows balance -100 but its page has -200',
    'Ledger "ecocrew": balance -200 is not credits less debits (-400)',
    'Ledger "ecocrew": the API says 3 entries but returned 2',
    'Ledger "ecocrew": an entry has status "refund" (expected debit or credit)',
    'Ledger "ecocrew": an entry has amount 0 (expected above 0)'
  ])
})

test('judgeLedgerTable and judgeLedgerPage: the list and a ledger page show the API', () => {
  const h = { id: 'h', name: 'ecocrew', balance: -2441, city: { city: 'Bengaluru' } }
  assert.deepEqual(judgeLedgerTable([h], [['1', 'ecocrew', 'Bengaluru', '₹ -2,441.00', 'View Add Credit']]), [])
  assert.deepEqual(judgeLedgerTable([h], [['1', 'ecocrew', 'Pune', '₹ 0.00', '']]), [
    'Ledger "ecocrew": the table shows city "Pune" but the API has "Bengaluru"',
    'Ledger "ecocrew": the table shows balance "₹ 0.00" but the API has "₹ -2,441.00"'
  ])
  const bd = { accHolder: { balance: -2441 }, ledger: [e('debit', 234), e('credit', 50)] }
  assert.deepEqual(judgeLedgerPage(h, bd, 'CURRENT BALANCE | ₹ -2,441.00', [['04 Dec 2026, 07:44 PM', 'DEBIT', '- ₹ 234.00', 'View'], ['04 Dec 2026, 07:44 PM', 'CREDIT', '+ ₹ 50.00', 'View']]), [])
  assert.deepEqual(judgeLedgerPage(h, bd, 'CURRENT BALANCE | ₹ 0.00', [['x', 'CREDIT', '- ₹ 234.00', '']]), [
    'Ledger "ecocrew": the page does not show the current balance ₹ -2,441.00',
    'Ledger "ecocrew": the page shows 1 transactions but the API page has 2',
    'Ledger "ecocrew": transaction 1 shows CREDIT but the API has DEBIT'
  ])
})

import { LIST_API } from '../src/admin/master-lists.mjs'
import { judgeRowsAgainstApi } from '../src/admin/pageapi.mjs'

test('LIST_API maps each list table to its API fields (amount text, ON/OFF, counts)', () => {
  const list = (name) => LIST_API.find((l) => l.name === name)
  const pay = list('NGO payments')
  const api = { data: [{ n_name: 'Smile', paid: 6004, pending: '204195.00', n_contact: '9000000001', n_email: 'a@b.in' }] }
  assert.deepEqual(judgeRowsAgainstApi([['1', 'Smile', '6,004.00', '2,04,195.00', '9000000001', 'a@b.in', 'Pay']], pay.rows(api), pay.fields, pay.name), [])
  const p = judgeRowsAgainstApi([['1', 'Smile', '6,004.00', '2,04,195.00', '9000000009', 'x@b.in', 'Pay']], pay.rows(api), pay.fields, pay.name)
  assert.deepEqual(p, ['NGO payments: row 1 shows a different mobile than the API', 'NGO payments: row 1 shows a different email than the API'])
  const rc = list('Rate card categories')
  assert.deepEqual(judgeRowsAgainstApi([['1', 'Papers', '11', '10', 'View materials', 'OFF']], rc.rows({ result: [{ name: 'Papers', materials: '11', active_materials: '10', active: false }] }), rc.fields, rc.name), [])
  const modes = list('Payment modes')
  assert.equal(modes.rows(Array.from({ length: 12 }, () => ({}))).length, 10)
})

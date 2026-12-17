import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cellNumber, cellParts, flattenRow, compareTable, judgeTotalRow, judgeWidget, judgeFigures, judgeWidgetScope, lastPerRequest, requestKey, crossWidgetNotes, placeSections, judgeSections, judgeKpiTab, previousPeriod, judgeFilterRequest, recordWidgets } from '../src/admin/dashboard-widgets.mjs'

const API = 'https://api.example.test'
const table = (head, rows, foot = []) => ({ head, rows, foot })

test('cellNumber reads money, commas, percents and units; dates, mobiles and dashes are not numbers', () => {
  assert.equal(cellNumber('₹ 1,23,456.50'), 123456.5)
  assert.equal(cellNumber('12%'), 12)
  assert.equal(cellNumber('35 kg'), 35)
  for (const t of ['-', '', '12-05-2026', '2026-05-12', '9876543210', 'Pune']) assert.equal(cellNumber(t), null, t)
  assert.deepEqual(cellParts('2/0'), [2, 0])
})

test('flattenRow nests keys and turns numeric strings into numbers', () => {
  assert.deepEqual(flattenRow({ month: 'May', total: '12', b2c: { count: 3, value: null } }), { total: 12, 'b2c.count': 3, 'b2c.value': null })
})

test('compareTable ties each column to the API field equal in every row', () => {
  const rows = [{ month: 'May', total_orders: 3, value: 120.004 }, { month: 'June', total_orders: 5, value: 80 }]
  const r = compareTable('Monthly', table(['Month', 'Orders', 'Value'], [['May', '3', '₹ 120.00'], ['June', '5', '₹ 80.00']]), rows)
  assert.deepEqual(r.problems, [])
  assert.equal(r.matched, 4)
})

test('compareTable names the row that differs from the field the other rows follow', () => {
  const rows = [{ c: 1 }, { c: 2 }, { c: 3 }]
  const r = compareTable('W', table(['Name', 'Count'], [['a', '1'], ['b', '2'], ['c', '9']]), rows)
  assert.deepEqual(r.problems, ['W: row 3 "Count" shows 9, the API field c gives 3'])
})

test('a column of zeros that no field gives is a widget reading a missing field; mobiles are never printed', () => {
  const zero = compareTable('W', table(['Count'], [['0'], ['0']]), [{ x: 4 }, { x: 5 }])
  assert.match(zero.problems[0], /shows 0 in every row/)
  const mob = compareTable('W', table(['Executive no'], [['11'], ['12'], ['99']]), [{ n: 11 }, { n: 12 }, { n: 13 }])
  assert.deepEqual(mob.problems, ['W: row 3 "Executive no" differs from the API'])
})

test('a row Total is compared with the sum of the same-named fields, not with the one reason that agrees in most rows', () => {
  // OBSERVED live: B2B Cancelled Orders, Total = every reason's .total; "Change of plans" alone agreed in 6 of 8 rows
  const r = (a, b) => ({ month: 'M', 'Change of plans': { total: a, admin: 0, user: a }, 'Personal reasons': { total: b, admin: 0, user: b } })
  const rows = [r(0, 0), r(1, 0), r(0, 2), r(1, 0)]
  const screen = table(['Month', 'Total', 'Change of plans', 'Personal reasons'], [['M', '0', '0/0', '0/0'], ['M', '1', '0/1', '0/0'], ['M', '2', '0/0', '0/2'], ['M', '1', '0/1', '0/0']])
  assert.deepEqual(compareTable('B2B Cancelled', screen, rows).problems, [])
  const wrong = table(screen.head, [...screen.rows.slice(0, 3), ['M', '5', '0/1', '0/0']])
  assert.deepEqual(compareTable('B2B Cancelled', wrong, rows).problems, ['B2B Cancelled: row 4 "Total" shows 5, the API field sum(*.total) gives 1'])
})

test('a column no field equals is computed on screen and only noted', () => {
  const r = compareTable('W', table(['Ratio'], [['7'], ['8']]), [{ a: 1 }, { a: 2 }])
  assert.deepEqual(r.problems, [])
  assert.match(r.notes[0], /computed on the screen/)
})

test('judgeTotalRow: a Total that does not add up is a problem; a summed average is a note', () => {
  const t = table(['Month', 'Orders', 'Average'], [['May', '3', '10'], ['June', '5', '20']], ['Total', '9', '30'])
  const r = judgeTotalRow('W', t)
  assert.deepEqual(r.problems, ['W: Total "Orders" is 9, its rows add up to 8'])
  assert.match(r.notes[0], /adds up the "Average"/)
})

test('judgeWidget picks the API list of the same length that agrees, and reports a table nothing agrees with', () => {
  const answers = [{ url: `${API}/analysis/a?city=1`, body: { data: [{ n: 1 }, { n: 2 }] } }, { url: `${API}/analysis/b?city=1`, body: [{ n: 7 }] }]
  assert.equal(judgeWidget({ title: 'W', table: table(['N'], [['1'], ['2']]) }, answers).source, '/analysis/a .data')
  assert.match(judgeWidget({ title: 'W', table: table(['N'], [['4'], ['5'], ['6']]) }, answers).problems[0], /no API answer the page loaded agrees with it \(answer sizes: 1, 2\)/)
  assert.deepEqual(judgeWidget({ title: 'W', table: table(['N'], []) }, answers).problems, [])
})

test('judgeFigures wants every pill and KPI number in some answer', () => {
  const answers = [{ url: `${API}/analysis/KPIs`, body: { orders: 7, nested: { value: '1200.5' } } }]
  assert.deepEqual(judgeFigures([{ title: 'P', text: 'Total B2C orders : 7' }, { title: 'K', text: 'Value\n₹ 1,200.50' }], answers), [])
  assert.match(judgeFigures([{ title: 'P', text: 'Total : 8' }], answers)[0], /"Total : 8" is not in any API answer/)
})

test('judgeWidgetScope wants the selected city or the same warehouses on every widget request; global endpoints are skipped', () => {
  const ok = [`${API}/analysis/a?city=c1`, `${API}/analysis/b?warehouseIds=w2,w1`, `${API}/analysis/c?warehouseIds=w1,w2`, `${API}/analysis/survey`]
  assert.deepEqual(judgeWidgetScope(ok, 'c1'), [])
  const bad = [`${API}/analysis/a?city=c2`, `${API}/analysis/b`, `${API}/analysis/c?warehouseIds=w1`, `${API}/analysis/d?warehouseIds=w1`, `${API}/analysis/e?warehouseIds=w9`]
  assert.deepEqual(judgeWidgetScope(bad, 'c1'), [
    '/analysis/a: the request asks for another city than the one selected',
    '/analysis/b: the request carries neither the selected city nor its warehouses, so the widget shows every city',
    '/analysis/e: the request sends other warehouses than the rest of the dashboard'
  ])
})

test('lastPerRequest keeps the latest answer per widget request (a city switch refetches)', () => {
  const r = lastPerRequest([{ url: `${API}/analysis/x?type=user&city=1`, body: 1 }, { url: `${API}/analysis/x?type=business`, body: 2 }, { url: `${API}/analysis/x?type=user&city=2`, body: 3 }])
  assert.deepEqual(r.map((a) => a.body), [3, 2])
})

test('crossWidgetNotes flags the same month counted differently across widgets, as a HYPOTHESIS note', () => {
  const answers = [
    { url: `${API}/analysis/monthly-order-details-b2c`, body: [{ month: 'May', total_orders: 10 }] },
    { url: `${API}/analysis/slot-analysis`, body: [{ b2c_count: 4 }, { b2c_count: 5 }] },
    { url: `${API}/analysis/KPIs`, body: { installs: 500, customers: 500 } }
  ]
  const notes = crossWidgetNotes(answers, 'May')
  assert.ok(notes.some((n) => /installs and customers are both 500/.test(n)))
  assert.ok(notes.some((n) => /B2C orders in May differ between widgets: Monthly order details 10, Slot analysis 9/.test(n)))
  assert.ok(notes.every((n) => n.startsWith('HYPOTHESIS')))
})

test('review fixes: a row without the field counts as 0; one chance match is not a majority', () => {
  assert.deepEqual(compareTable('W', table(['Count'], [['3'], ['5'], ['0']]), [{ c: 3 }, { c: 5 }, {}]).problems, [], 'formatNumber shows a missing field as 0')
  const chance = compareTable('W', table(['X'], [['0'], ['7']]), [{ y: 0 }, { y: 3 }])
  assert.deepEqual(chance.problems, [])
  assert.match(chance.notes[0], /computed on the screen/)
})

test('review fixes: a table with no numbers is noted, not failed', () => {
  const r = judgeWidget({ title: 'Executives', table: table(['Name', 'Area'], [['A', 'North'], ['B', 'South']]) }, [{ url: `${API}/analysis/x`, body: [{ n: 1 }] }])
  assert.deepEqual(r.problems, [])
  assert.match(r.notes[0], /shows no numbers/)
})

test('review fixes: whole-number columns may drift by rounding in the Total row', () => {
  assert.deepEqual(judgeTotalRow('W', table(['Month', 'Weight'], [['a', '1'], ['b', '1'], ['c', '1']], ['Total', '4'])).problems, [])
  assert.equal(judgeTotalRow('W', table(['Month', 'Weight'], [['a', '1'], ['b', '1']], ['Total', '9'])).problems.length, 1)
  assert.equal(judgeTotalRow('W', table(['Month', 'Orders'], [['a', '1'], ['b', '1'], ['c', '1']], ['Total', '4'])).problems.length, 1, 'counts are never rounded')
})

test('review fixes: two widgets on one endpoint with other parameters keep both answers; a city switch still replaces', () => {
  const r = lastPerRequest([
    { url: `${API}/analysis/m?year=2025&city=1`, body: 'a' },
    { url: `${API}/analysis/m?year=2026&city=1`, body: 'b' },
    { url: `${API}/analysis/m?year=2026&city=2`, body: 'c' }
  ])
  assert.deepEqual(r.map((a) => a.body), ['a', 'c'])
  assert.equal(requestKey(`${API}/analysis/x?type=user&city=1&year=2026`), '/analysis/x user year=2026')
})

const section = (title, tables = [], pills = []) => ({ title, tables, pills })

test('a widget is compared with its own API: a lookalike answer of the same length cannot hide a broken column', () => {
  // OBSERVED 2026-12-17: Monthly New Users showed zeros and was "confirmed" by the B2B orders answer
  const screen = table(['Month', 'New Users', 'Active User', 'Total Users'], [['Dec', '109', '0', '0'], ['Nov', '73', '0', '0'], ['Oct', '2,270', '0', '0']])
  const b2b = { url: `${API}/analysis/monthly-order-details-b2b?year=2026`, body: [{ orders: 0 }, { orders: 0 }, { orders: 0 }] }
  const users = { url: `${API}/sandbox/analysis/new-user-analysis?month=12&year=2026`, body: [{ new_users: '109', unique_users: '7' }, { new_users: '73', unique_users: '8' }, { new_users: '2270', unique_users: '1720' }] }
  assert.deepEqual(judgeWidget({ title: 'Monthly New Users', table: screen }, [b2b, users]).problems, [], 'the old guess passes it')
  const r = judgeSections([section('Monthly New Users', [screen])], [b2b, users])
  assert.equal(r.problems.length, 2)
  assert.match(r.problems[0], /"Active User" shows 0 in every row/)
  assert.match(judgeSections([section('Monthly New Users', [screen])], [b2b]).problems[0], /its API \(.*new-user-analysis\) gave no answer/)
})

test('repeated titles are placed by page order; an unexpected number of them, or a new widget, is guessed with a note', () => {
  assert.deepEqual(placeSections([section('B2C'), section('B2C'), section('B2C')]).map((s) => s.label), ['B2C (weekly-pickup-analysis user)', 'B2C (monthly-order-details-b2c)', 'B2C (monthly-report b2c)'])
  assert.deepEqual(placeSections([section('B2C'), section('B2C')]).map((s) => s.source), [null, null])
  const r = judgeSections([section('Brand new', [table(['N'], [['5'], ['6']])])], [{ url: `${API}/analysis/new`, body: [{ n: 5 }, { n: 6 }] }])
  assert.deepEqual(r.problems, [])
  assert.match(r.notes[0], /Brand new: .*not in WIDGET_SOURCES/)
})

test('"No data" is right only when the API sent no rows; a null figure is shown as 0', () => {
  const vendors = (body) => judgeSections([section('Top Vendors')], [{ url: `${API}/analysis/vendor-analysis?month=12`, body }]).problems
  assert.deepEqual(vendors([]), [])
  assert.deepEqual(vendors([{ name: 'A' }]), ['Top Vendors: the widget shows no rows, but its API (/analysis/vendor-analysis) sent 1'])
  const b2b = (text, summary) => judgeFigures([{ title: 'B2B', text }], [{ url: API, body: { countAndAmount: summary, tableData: [] } }])
  for (const text of ['Total orders value : ₹ 0', 'Total orders value : -', 'Total B2B orders : 0']) assert.deepEqual(b2b(text, [{ total_b2b_orders: '0', total_order_amount: null }]), [], text)
  assert.deepEqual(b2b('Total B2B orders : 0', []), [])
})

test('each KPI card is compared with its own API field, not with any number the API sent', () => {
  const answers = [{ url: `${API}/analysis/KPIs`, body: { numberOfB2BOrders: 507, currentMonthUsersOrders: '90', numberOfB2COrder: 12674 } }]
  const cards = ['Total B2B orders\n507', 'New Users B2C orders\n\n90', 'Total B2C orders\n12,674']
  assert.deepEqual(judgeKpiTab('Orders', cards, answers), { problems: [], notes: [] })
  assert.deepEqual(judgeKpiTab('Orders', ['Total B2B orders\n90', ...cards.slice(1)], answers).problems, ['KPI tab Orders: "Total B2B orders" shows "90", the API field numberOfB2BOrders gives 507'])
  assert.match(judgeKpiTab('Orders', cards.slice(1), answers).problems[0], /"Total B2B orders" is not shown/)
  assert.match(judgeKpiTab('Orders', cards, [{ ...answers[0], body: { numberOfB2BOrders: 507, numberOfB2COrder: 12674 } }]).problems[0], /does not send its field currentMonthUsersOrders/)
  assert.match(judgeKpiTab('Orders', [...cards, 'Extra\n1'], answers).notes[0], /"Extra" is not in KPI_TABS/)
  assert.match(judgeKpiTab('Charges', [], answers).problems[0], /gave no answer/)
  const cash = { total_we_owe_users: 1, total_users_owe_us: 2, total: -7644, users_with_positive_balance: 0, users_with_negative_balance: 0, users_with_zero_balance: 0, total_users_with_referrals: null }
  const shown = ['We Owe Users\n₹ 1.00', 'Users Owe Us\n₹ 2.00', 'Net Total\n₹ -7,644.00', 'Users Positive Balance\n0', 'Users Negative Balance\n0', 'Zero Balance Users\n0', 'Users With Referrals\n0']
  assert.deepEqual(judgeKpiTab('Ecocash', shown, [{ url: `${API}/analysis/pickup-charge-analysis`, body: { ecocash: cash } }]).problems, [])
})

test('previousPeriod reads month and year pickers only, and steps back over January', () => {
  assert.deepEqual(previousPeriod('Dec 2026'), { pick: 'Nov', year: 2026, month: 11, otherYear: false })
  assert.deepEqual(previousPeriod('Jan 2026'), { pick: 'Dec', year: 2025, month: 12, otherYear: true })
  assert.deepEqual(previousPeriod('2026'), { pick: '2025', year: 2025, month: null, otherYear: false })
  for (const t of ['01 Dec 2026 – 31 Dec 2026', 'Export', 'Abc 2026', '']) assert.equal(previousPeriod(t), null, t)
})

test('a filter that sends nothing, or asks for something else, is a problem; the right request is the one compared', () => {
  const f = { label: 'Top Vendors', source: '/analysis/vendor-analysis', chose: 'Nov 2026', fits: (q) => q.get('month') === '11' }
  const dec = { url: `${API}/analysis/vendor-analysis?month=12`, body: [] }
  const nov = { url: `${API}/analysis/vendor-analysis?month=11`, body: [] }
  assert.match(judgeFilterRequest(f, []).problems[0], /sent no request, so the filter does nothing/)
  assert.match(judgeFilterRequest(f, [dec]).problems[0], /the request does not ask for it/)
  assert.deepEqual(judgeFilterRequest(f, [dec, nov]), { problems: [], answers: [nov] })
})

test('a pill is compared with its own field: a null or a quiet day elsewhere in the answer does not excuse a wrong 0', () => {
  const answers = [{ url: API, body: { countAndAmount: [{ total_b2c_orders: '7', total_order_amount: null }], tableData: [{ total_b2c_orders: 0, note: null }] } }]
  const pill = (text, a = answers) => judgeFigures([{ title: 'B2C', text }], a)
  assert.deepEqual(pill('Total B2C orders : 7'), [])
  assert.deepEqual(pill('Total B2C orders : 0'), ['B2C: "Total B2C orders : 0", the API field total_b2c_orders gives 7'])
  assert.match(pill('Total B2C orders : 0', [{ url: API, body: { countAndAmount: [{ renamed: 7 }] } }])[0], /does not send its field total_b2c_orders/)
})

test('cells with three parts are compared part by part; a date with slashes is still not a number', () => {
  assert.deepEqual(cellParts('1 / 3 / 1'), [1, 3, 1])
  assert.deepEqual(cellParts('12/05/2026'), [null])
  const api = [{ placed: 1, completed: 3, cancelled: 2 }, { placed: 2, completed: 4, cancelled: 1 }, { placed: 5, completed: 9, cancelled: 0 }]
  const area = (cells) => judgeSections([section('Areas', [table(['Order P/C/C'], cells.map((c) => [c]))])], [{ url: `${API}/analysis/area-wise-analysis`, body: api }]).problems
  assert.deepEqual(area(['1 / 3 / 2', '2 / 4 / 1', '5 / 9 / 0']), [])
  assert.deepEqual(area(['1 / 3 / 2', '2 / 4 / 1', '5 / 8 / 0']), ['Areas: row 3 "Order P/C/C (part 2)" shows 8, the API field completed gives 9'])
})

test('a column of dashes is named in a note, never dropped silently', () => {
  const r = compareTable('Users', table(['Month', 'New', 'Total Users'], [['Dec', '5', '-'], ['Nov', '6', '-']]), [{ n: 5 }, { n: 6 }])
  assert.deepEqual(r.problems, [])
  assert.match(r.notes[0], /"Total Users" shows "-" in every row/)
})

test('an empty widget that asked nothing is a note; one that shows figures, or whose request failed, is not excused', () => {
  const rows = table(['Title', 'Count'], [['Friends', '3'], ['Ads', '4']])
  const empty = judgeSections([section('Survey Records')], [])
  assert.deepEqual(empty.problems, [])
  assert.match(empty.notes[0], /did not ask its API/)
  assert.match(judgeSections([section('Survey Records', [rows])], []).problems[0], /gave no answer/)
  assert.match(judgeSections([section('B2C Collection', [], ['Total : 7'])], []).problems[0], /gave no answer/)
  const failed = { url: `${API}/analysis/user-survey-record?month=12`, status: 500, body: { message: 'x' } }
  assert.deepEqual(judgeSections([section('Survey Records')], [], [failed]), { problems: [], notes: [], widgets: [] }, 'the 500 itself is reported by the recorder')
  assert.deepEqual(judgeKpiTab('Users', ['Total app installs\n0'], []).problems, [])
  assert.match(judgeKpiTab('Users', ['Total app installs\n5'], []).problems[0], /gave no answer/)
})

test('a filtered request that failed was still sent: no "the filter does nothing", and its answer is not compared', () => {
  const f = { label: 'Top Vendors', source: '/analysis/vendor-analysis', chose: 'Nov 2026', fits: (q) => q.get('month') === '11' }
  assert.deepEqual(judgeFilterRequest(f, [{ url: `${API}/analysis/vendor-analysis?month=11`, status: 500, body: { message: 'x' } }]), { problems: [], answers: [] })
  assert.match(judgeFilterRequest(f, [{ url: `${API}/analysis/vendor-analysis?month=12`, status: 500 }]).problems[0], /does not ask for it/)
})

test('the recorder keeps refused, lost and unanswered requests apart from good ones, and ignores the ones the page dropped', async () => {
  const on = {}
  const rec = recordWidgets({ page: { on: (e, f) => { on[e] = f }, off: (e) => { delete on[e] } } })
  const ask = (path, failure) => { const req = { method: () => 'GET', url: () => `${API}/analysis/${path}`, failure: () => ({ errorText: failure }) }; on.request(req); return req }
  const reply = (req, status, body) => { on.response({ request: () => req, status: () => status, json: async () => body }); on.requestfinished(req) }
  const slow = ask('a?city=1')
  reply(ask('a?city=2'), 200, ['new city'])
  reply(slow, 200, ['old city, answered late'])
  reply(ask('b'), 500, {})
  on.requestfailed(ask('c', 'net::ERR_CONNECTION_RESET'))
  on.requestfailed(ask('d', 'net::ERR_ABORTED'))
  ask('e')
  const r = await rec.answers()
  assert.deepEqual(r.answers.map((a) => a.body), [['new city']])
  assert.deepEqual(r.asked.length, 4)
  assert.deepEqual(r.problems, ['/analysis/b: the API answered 500', '/analysis/c: the request failed (net::ERR_CONNECTION_RESET)', '/analysis/e: the API did not answer in time'])
  rec.stop()
  assert.deepEqual(Object.keys(on), [])
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgeRowsAgainstApi } from '../src/admin/pageapi.mjs'
import {
  parseNum, parseQuantities, parseListDate, parseFleetOverview, parseVehicleDetail, parseClientDetail, parsePending, vehicleStatusKey,
  judgeStockSummary, judgeInwardList, judgeInwardRow, judgeOutwardRow, judgeDismantled, judgeFleet, judgeStatusFilter, judgeVehicleDetail, judgeClient, API_FIELDS
} from '../src/admin/warehouse-ops.mjs'

test('parseNum reads Indian grouping, signs and units', () => {
  assert.equal(parseNum('₹ 3,94,081.24'), 394081.24)
  assert.equal(parseNum('+ ₹ 70,103.00'), 70103)
  assert.equal(parseNum('- ₹ 5.50'), -5.5)
  assert.equal(parseNum('7.00 kg'), 7)
  assert.ok(Number.isNaN(parseNum('Paid')))
})

test('parseQuantities splits kilos and pieces', () => {
  assert.deepEqual(parseQuantities('16.00 kg15 piece'), { kg: 16, piece: 15 })
  assert.deepEqual(parseQuantities('1,340.00 kg'), { kg: 1340, piece: 0 })
  assert.deepEqual(parseQuantities(''), { kg: 0, piece: 0 })
})

test('parseListDate reads the admin list format and refuses others', () => {
  assert.ok(parseListDate('06-11-2026, 11:39 AM') < parseListDate('06-11-2026, 11:39 PM'))
  assert.ok(parseListDate('05-11-2026, 05:07 PM') < parseListDate('06-11-2026, 10:10 AM'))
  assert.equal(parseListDate('2026-11-06'), null)
  assert.equal(parseListDate('12-01-2026, 12:05 AM') < parseListDate('12-01-2026, 12:05 PM'), true)
})

const OVERVIEW = 'Overview\nVehicle\nVendor\nReplacement Vehicle\nOverview\nYeshwanthpur Warehouse\nTotal Vehicles: 4\nOPERATIONAL\n4\nMAINTENANCE\n0\nRETIRED\n0\nBegur Warehouse\nTotal Vehicles: 4\nOPERATIONAL\n3\nMAINTENANCE\n1\nRETIRED\n0\nPune\nTotal Vehicles: 0\nOPERATIONAL\n0\nMAINTENANCE\n0\nRETIRED\n0\n'
test('parseFleetOverview reads one card per warehouse', () => {
  assert.deepEqual(parseFleetOverview(OVERVIEW), [
    { name: 'Yeshwanthpur Warehouse', total: 4, operational: 4, maintenance: 0, retired: 0 },
    { name: 'Begur Warehouse', total: 4, operational: 3, maintenance: 1, retired: 0 },
    { name: 'Pune', total: 0, operational: 0, maintenance: 0, retired: 0 }
  ])
  assert.deepEqual(parseFleetOverview('nothing here'), [])
})

test('parseVehicleDetail reads the header and the core fields', () => {
  const text = 'Back\nKA-34-YU-3490\nOperational\nAssigned Executive: Amby • Phone: 9000000012\nInfo & Documents\nCore Vehicle Details\nREGISTRATION NUMBER *\nFUEL TYPE\nElectric\nOWNERSHIP\nAdhoc\nWAREHOUSE\nYeshwanthpur Warehouse\nVENDOR\nFyn\nRENTAL / LEASE COST'
  assert.deepEqual(parseVehicleDetail(text), { reg: 'KA-34-YU-3490', status: 'Operational', executive: 'Amby', phone: '9000000012', ownership: 'Adhoc', warehouse: 'Yeshwanthpur Warehouse', vendor: 'Fyn' })
  assert.equal(parseVehicleDetail('Back\nKA-1\nIn Maintenance\nCore Vehicle Details').executive, '')
  const free = parseVehicleDetail('Back\nKA-2\nIn Maintenance\nAssigned Executive: N/A • Phone: N/A\nOWNERSHIP\nOwned\nWAREHOUSE\nBegur\nVENDOR\nRENTAL / LEASE COST')
  assert.deepEqual([free.executive, free.phone, free.vendor], ['', '', ''])
})

test('parseClientDetail reads the client block and both balances', () => {
  const text = 'Outward Client Invoices\nClient Details\nName\nAbdul Carboard\nMobile\n9000000014\nCompany Name\n-\nType\nIndividual\nBalance Sheet:\n+ ₹ 70,103.00\nTotal Balance:\n+ ₹ 70,103.00\nAdd Funds'
  assert.deepEqual(parseClientDetail(text), { name: 'Abdul Carboard', mobile: '9000000014', company: '-', type: 'Individual', balanceSheet: 70103, totalBalance: 70103 })
})

test('parsePending tells an amount from a paid word', () => {
  assert.deepEqual(parsePending('₹ 20,100.00'), { kind: 'amount', value: 20100, text: '₹ 20,100.00' })
  assert.equal(parsePending('Paid from balance sheet').kind, 'paid')
  assert.equal(parsePending('Paid').kind, 'paid')
})

test('vehicleStatusKey maps the list words to the overview words', () => {
  assert.equal(vehicleStatusKey('In Maintenance'), 'maintenance')
  assert.equal(vehicleStatusKey('Operational'), 'operational')
  assert.equal(vehicleStatusKey('Gone'), null)
})

const stock = () => ({
  total: 394081.24 - 88562.58 + 100,
  categories: [
    { name: 'Papers', inHouse: 10, inward: 15, outward: 5, total: 100, products: [{ name: 'News', inHouse: 6, price: 10, total: 60 }, { name: 'Mix', inHouse: 4, price: 10, total: 40 }] },
    { name: 'Plastic', inHouse: 7, inward: 7, outward: 0, total: 28, products: [{ name: 'Black', inHouse: 7, price: 4, total: 28 }] }
  ]
})
test('a consistent stock summary has no problems', () => {
  const s = stock(); s.total = 128
  assert.deepEqual(judgeStockSummary(s), [])
})
test('judgeStockSummary names each way the stock can disagree', () => {
  const s = stock(); s.total = 130
  s.categories[0].inHouse = 11
  s.categories[1].products[0].total = 30
  const text = judgeStockSummary(s).join('\n')
  assert.match(text, /Total stock summary/)
  assert.match(text, /Papers: in-house 11 is not inward 15 minus outward 5/)
  assert.match(text, /Plastic: its products' amounts/)
  assert.match(text, /Plastic \/ Black: price 4 x in-house 7/)
  assert.deepEqual(judgeStockSummary({ total: 0, categories: [] }), ['The stock summary lists no categories'])
})

test('judgeInwardList wants known types, readable dates and newest first', () => {
  const ok = [{ date: '06-11-2026, 11:39 AM', type: 'User' }, { date: '05-11-2026, 05:07 PM', type: 'Manager' }]
  assert.deepEqual(judgeInwardList(ok), [])
  const bad = [{ date: '05-11-2026, 05:07 PM', type: 'Vendor' }, { date: '06-11-2026, 11:39 AM', type: 'User' }, { date: 'soon', type: 'User' }]
  const text = judgeInwardList(bad).join('\n')
  assert.match(text, /type "Vendor"/)
  assert.match(text, /not newest first/)
  assert.match(text, /unreadable date "soon"/)
})

const mat = (name, price, q, l, amount) => ({ name, price, qty: { kg: q, piece: 0 }, loaded: { kg: l, piece: 0 }, amount })
test('judgeInwardRow accepts a user pickup that loaded less than declared (amount follows the loaded quantity)', () => {
  const detail = { rows: [mat('Motors', 25, 5, 4, 125), mat('Paper', 12, 3, 2, 36)], total: 161 }
  assert.deepEqual(judgeInwardRow({ date: 'd', amount: 124, qty: { kg: 8, piece: 0 } }, detail), [])
})
test('judgeInwardRow reports a wrong amount, quantity, line and total', () => {
  const detail = { rows: [mat('Motors', 25, 5, 5, 130)], total: 125 }
  const text = judgeInwardRow({ date: 'd', amount: 90, qty: { kg: 9, piece: 0 } }, detail).join('\n')
  assert.match(text, /Motors price 25 x quantity 5 is not/)
  assert.match(text, /details total/)
  assert.match(text, /list amount/)
  assert.match(text, /list quantity 9 kg/)
  assert.match(judgeInwardRow({ date: 'd', amount: 1, qty: { kg: 0, piece: 0 } }, { rows: [], total: 0 })[0], /no materials/)
})

const om = (name, price, qty, amount) => ({ name, price, qty, amount })
const orow = (o = {}) => ({ date: 'd', vendor: 'Ambar', amount: 80, products: 2, pending: { kind: 'paid', text: 'Paid' }, ...o })
test('judgeOutwardRow accepts rounding to the rupee and a paid row', () => {
  const detail = { rows: [om('A', 13.92, 3.95, 54.98), om('B', 2.08, 12, 24.96)], total: 80, pending: 0 }
  assert.deepEqual(judgeOutwardRow(orow(), detail), [])
})
test('judgeOutwardRow reports an empty details page, a wrong count, total and pending', () => {
  assert.match(judgeOutwardRow(orow({ amount: 21600, products: 1 }), { rows: [], total: 0, pending: 0 })[0], /lists no materials/)
  const detail = { rows: [om('A', 10, 2, 20)], total: 25, pending: 5 }
  const text = judgeOutwardRow(orow({ amount: 30, products: 2, pending: { kind: 'amount', value: 9, text: '₹ 9' } }), detail).join('\n')
  assert.match(text, /2 product\(s\), details list 1/)
  assert.match(text, /details total/)
  assert.match(text, /list amount/)
  assert.match(text, /list pending/)
  assert.match(judgeOutwardRow(orow({ amount: 20, products: 1 }), { rows: [om('A', 10, 2, 20)], total: 20, pending: 4 }).join(), /says "Paid"/)
})

test('judgeDismantled checks rows and popups', () => {
  const rows = [{ name: 'Carton', date: '17-11-2026, 12:30 PM', qty: 12, unit: 'kg' }, { name: 'Steel', date: '11-11-2026, 11:32 AM', qty: 0, unit: 'bag' }]
  const text = judgeDismantled(rows, { Carton: [], Steel: [{ name: 'x', qty: 2, unit: 'kg' }] }).join('\n')
  assert.match(text, /Steel.*not above zero/)
  assert.match(text, /unit "bag"/)
  assert.match(text, /Carton: the products popup lists nothing/)
  assert.deepEqual(judgeDismantled([rows[0]], { Carton: [{ name: 'x', qty: 2, unit: 'kg' }] }), [])
})

const veh = (reg, status, warehouse, o = {}) => ({ reg, status, warehouse, ownership: 'Owned', vendor: 'N/A', executive: 'Unassigned', ...o })
test('judgeFleet accepts an overview that matches the list', () => {
  const overview = [{ name: 'A', total: 2, operational: 1, maintenance: 1, retired: 0 }, { name: 'B', total: 0, operational: 0, maintenance: 0, retired: 0 }]
  assert.deepEqual(judgeFleet(overview, [veh('K1', 'Operational', 'A'), veh('K2', 'In Maintenance', 'A')]), [])
})
test('judgeFleet reports sums, per-status counts, duplicates and unknown statuses', () => {
  const overview = [{ name: 'A', total: 3, operational: 1, maintenance: 1, retired: 0 }]
  const text = judgeFleet(overview, [veh('K1', 'Operational', 'A'), veh('K1', 'Operational', 'A'), veh('K3', 'Lost', 'A')]).join('\n')
  assert.match(text, /total 3 is not operational 1 \+ maintenance 1/)
  assert.match(text, /K1 is listed more than once/)
  assert.match(text, /unknown status "Lost"/)
  assert.match(text, /overview says 1 maintenance, the Vehicle list has 0/)
  assert.match(judgeFleet([], []).join(), /no warehouses/)
})
test('judgeStatusFilter wants only that status and the overview count', () => {
  assert.deepEqual(judgeStatusFilter('maintenance', [veh('K2', 'In Maintenance', 'A')], 1), [])
  const text = judgeStatusFilter('maintenance', [veh('K2', 'In Maintenance', 'A'), veh('K1', 'Operational', 'A')], 1).join('\n')
  assert.match(text, /still shows 1 vehicle/)
  assert.match(text, /shows 2 vehicle\(s\) but the overview counts 1/)
})

test('judgeVehicleDetail compares every shown field', () => {
  const row = veh('KA-34-YU-3490', 'Operational', 'Yeshwanthpur Warehouse', { ownership: 'Adhoc', vendor: 'Fyn', executive: 'Amby 9000000012' })
  const detail = { reg: 'KA-34-YU-3490', status: 'Operational', executive: 'Amby', phone: '9000000012', ownership: 'Adhoc', warehouse: 'Yeshwanthpur Warehouse', vendor: 'Fyn' }
  assert.deepEqual(judgeVehicleDetail(row, detail), [])
  const text = judgeVehicleDetail(row, { ...detail, status: 'Retired', warehouse: 'Begur Warehouse', phone: '9999999999' }).join('\n')
  assert.match(text, /status/)
  assert.match(text, /warehouse/)
  assert.match(text, /detail phone 9999999999/)
  const unassigned = veh('K9', 'In Maintenance', 'A')
  assert.deepEqual(judgeVehicleDetail(unassigned, { reg: 'K9', status: 'In Maintenance', executive: '', phone: '', ownership: 'Owned', warehouse: 'A', vendor: 'N/A' }), [])
  assert.match(judgeVehicleDetail(unassigned, { reg: 'K9', status: 'In Maintenance', executive: 'Zed', phone: '1', ownership: 'Owned', warehouse: 'A', vendor: 'N/A' }).join(), /unassigned/)
})

test('judgeClient checks identity, both balances and the ledger sum', () => {
  const row = { name: 'Abdul', mobile: '960', type: 'individual', balance: 70103 }
  const detail = { name: 'Abdul', mobile: '960', type: 'Individual', balanceSheet: 70103, totalBalance: 70103 }
  const ledger = [{ type: 'Advance', amount: 100000 }, { type: 'Consumption', amount: 27552 }, { type: 'Consumption', amount: 2345 }]
  assert.deepEqual(judgeClient(row, detail, ledger), [])
  const text = judgeClient({ ...row, balance: 5, mobile: '1' }, { ...detail, balanceSheet: 9 }, ledger).join('\n')
  assert.match(text, /list mobile 1/)
  assert.match(text, /list balance/)
  assert.match(text, /balance sheet/)
  // a ledger with other entry types, or only some pages read, cannot be summed
  assert.deepEqual(judgeClient(row, detail, [{ type: 'Refund', amount: 1 }]), [])
  assert.deepEqual(judgeClient(row, detail, ledger.slice(0, 1), { complete: false }), [])
  assert.match(judgeClient(row, detail, ledger.slice(0, 2)).join(), /advances minus consumption/)
})

test('judgeRowsAgainstApi compares rows in order: numbers within 0.01, text loosely, IST dates, mobiles never printed', () => {
  const api = [{ inward_id: 'i1', date: '2026-11-06T06:09:00.000Z', kg_quantity: 16, piece_quantity: 15, order_count: '2', amount: 120.5, type: 'user' }]
  const row = { date: '06-11-2026, 11:39 AM', type: 'User', amount: 120.5, orders: 2, qty: { kg: 16, piece: 15 } }
  assert.deepEqual(judgeRowsAgainstApi([row], api, API_FIELDS.inward, 'Inward'), [])
  assert.match(judgeRowsAgainstApi([{ ...row, amount: 100 }], api, API_FIELDS.inward, 'Inward')[0], /row 1 shows amount "100", the API gives "120.5"/)
  assert.match(judgeRowsAgainstApi([{ ...row, date: '06-11-2026, 06:09 AM' }], api, API_FIELDS.inward, 'Inward')[0], /date/)
  assert.match(judgeRowsAgainstApi([row, row], api, API_FIELDS.inward, 'Inward')[0], /shows 2 row\(s\), the API answer the page loaded has 1/)
  const client = { name: 'A', mobile: '9000000001', type: 'individual', balance: 70103, company: '-' }
  const p = judgeRowsAgainstApi([client], [{ name: 'A', mobile: '9000000002', type: 'individual', balance: '70103.00', companyName: null }], API_FIELDS.client, 'Clients')
  assert.equal(p.length, 1)
  assert.ok(!p[0].includes('900000000'))
  assert.deepEqual(judgeRowsAgainstApi([{ reg: 'KA01', ownership: 'Owned', status: 'In Maintenance', warehouse: 'Begur' }], [{ registrationNumber: 'KA01', ownership: 'owned', status: 'maintenance', warehouse: { area_name: 'Begur' } }], API_FIELDS.vehicle, 'Vehicles'), [])
})

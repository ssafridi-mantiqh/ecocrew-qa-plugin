import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BUSINESS_TABS, judgeBusinessTabs, judgeBusinessTable, judgeBusinessProfile } from '../src/admin/businesses.mjs'

const b = (over) => ({ id: 'aaaaaaaa-1', name: 'Green Mart', status: 'approved', isDeleted: false, referrerCode: null, user: { name: 'Asha', mobile: '9000000001', email: 'a@example.com' }, ...over })

test('BUSINESS_TABS: Active is approved, Pending is pending, Rejected is failed (what each tab asks the API for)', () => {
  assert.deepEqual(BUSINESS_TABS.map((t) => [t.path, t.status]), [['list-active', 'approved'], ['list-pending', 'pending'], ['list-rejected', 'failed']])
})

test('judgeBusinessTabs: each tab holds only its status, no business sits in two tabs, none is deleted', () => {
  const ok = [{ ...BUSINESS_TABS[0], rows: [b()] }, { ...BUSINESS_TABS[1], rows: [b({ id: 'bbbbbbbb-2', status: 'pending' })] }, { ...BUSINESS_TABS[2], rows: [] }]
  assert.deepEqual(judgeBusinessTabs(ok), [])
  const bad = [{ ...BUSINESS_TABS[0], rows: [b(), b({ id: 'cccccccc-3', status: 'pending', isDeleted: true })] }, { ...BUSINESS_TABS[1], rows: [b({ status: 'pending' })] }, { ...BUSINESS_TABS[2], rows: [] }]
  assert.deepEqual(judgeBusinessTabs(bad), [
    'Business cccccccc is on Active businesses with status "pending" (the tab asks for approved)',
    'Business cccccccc is deleted but listed on Active businesses',
    'Business aaaaaaaa is on both Active businesses and Pending businesses'
  ])
})

test('judgeBusinessTable: the table shows the API page; blanks show as -', () => {
  const api = [b(), b({ id: 'bbbbbbbb-2', name: 'Seshan', referrerCode: 'ECO1', user: { name: '', mobile: '9000000002', email: '' } })]
  const ui = [['1', 'Green Mart', 'Asha', '9000000001', 'a@example.com', '-', 'Active', 'View Details Block'], ['2', 'Seshan', '-', '9000000002', '-', 'ECO1', 'Active', 'View Details Block']]
  assert.deepEqual(judgeBusinessTable('Active businesses', api, ui), [])
  assert.deepEqual(judgeBusinessTable('Active businesses', api, [['1', 'Green Mart', 'Asha', '9000000001', 'a@example.com', 'X9', 'Active', '']]), [
    'Active businesses shows 1 rows but the API page has 2',
    'Business aaaaaaaa on Active businesses: the table shows referrer code "X9" but the API has "-"',
    'Business bbbbbbbb is in the Active businesses API page but not in the table'
  ])
})

test('judgeBusinessProfile: /business/user/:id and the profile page show the listed business', () => {
  const detail = { result: { id: 'aaaaaaaa-1', name: 'Green Mart', status: 'approved', userId: { mobile: '9000000001' } } }
  assert.deepEqual(judgeBusinessProfile(b(), detail, 'Business profile | Green Mart | 9000000001'), [])
  assert.deepEqual(judgeBusinessProfile(b(), { result: { ...detail.result, status: 'pending', userId: { mobile: '9000000009' } } }, 'Business profile'), [
    'Business aaaaaaaa: /business/user/:id says status "pending" but it is listed as approved',
    'Business aaaaaaaa: /business/user/:id has mobile ending 0009 but the list has 0001',
    'Business aaaaaaaa: the profile page does not show the business name'
  ])
})

test('judgeBusinessTabs: "reviewed" belongs on Active (web-admin shows it as Active), but not on Pending', () => {
  assert.deepEqual(judgeBusinessTabs([{ ...BUSINESS_TABS[0], rows: [b({ status: 'reviewed' })] }]), [])
  assert.deepEqual(judgeBusinessTabs([{ ...BUSINESS_TABS[1], rows: [b({ status: 'reviewed' })] }]), ['Business aaaaaaaa is on Pending businesses with status "reviewed" (the tab asks for pending)'])
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgeChargeSlabs, judgeConfigEntries, judgeConfigTable } from '../src/admin/configuration.mjs'

test('judgeChargeSlabs: the live B2C slabs pass; gaps, overlaps, an open slab before the end and negative charges fail', () => {
  assert.deepEqual(judgeChargeSlabs('B2C pickup charge', [{ from: 0, to: 300, charge: 30 }, { from: 301, to: 400, charge: 50 }, { from: 401, to: 0, charge: 0 }]), [])
  assert.deepEqual(judgeChargeSlabs('B2B pickup charge', [{ from: 0, to: 300, charge: 50 }]), [])
  assert.deepEqual(judgeChargeSlabs('X', [{ from: 10, to: 0, charge: -1 }, { from: 350, to: 300, charge: 5 }]), [
    'X: the first slab starts at 10, not 0',
    'X: slab 1 has a negative charge (-1)',
    'X: slab 1 is open-ended (to 0) but is not the last slab',
    'X: slab 2 ends (300) before it starts (350)'
  ])
  assert.deepEqual(judgeChargeSlabs('Y', [{ from: 0, to: 300, charge: 1 }, { from: 305, to: 0, charge: 1 }]), ['Y: slab 2 starts at 305 but the previous ends at 300 (expected 301)'])
})

const e = (name, configurationType, rewardingEcoPoints, status = true, cashback = null) => ({ id: name, name, configurationType, rewardingEcoPoints, status, cashback })

test('judgeConfigEntries: the live kinds of entry pass; bad versions, percentages, numbers and duplicate names fail', () => {
  const live = [e('app_version', 'app_version', '2.1.0'), e('Maintenance', 'app_version', '0', false), e('Payout Charge In Percentage ', 'payout_charge_percentage', '2.36', true, []),
    e('Tip value', 'tip_value', '0', true, { first: 30, second: 50, third: 100 }), e('cashback', 'cashback', '0', true, { 500: 25, 1000: 60 }), e('referral_reward', 'referral', '200', true, { cash: 50 }),
    e('profile signup', 'default', '50'), e('B2C pickup charge', 'b2c_pickup_charge', '-70', true, [{ from: 0, to: 0, charge: 30 }]), e('Home Page popup', 'home_page_popup', '0', false, { title: 't', desc: 'd', image: '' })]
  assert.deepEqual(judgeConfigEntries(live), [])
  assert.deepEqual(judgeConfigEntries([e('app_version', 'app_version', '2.1'), e('Payout', 'payout_charge_percentage', '120'), e('Tip value', 'tip_value', '0', true, { first: 'x' }), e('profile signup', 'default', '-5'), e('profile signup ', 'feedback', '1')]), [
    'Configuration "app_version" is active with version "2.1" (expected x.y.z)',
    'Configuration "Payout" is a percentage of 120 (expected 0 to 100)',
    'Configuration "Tip value" has a non-numeric or negative value for "first" (x)',
    'Configuration "profile signup" has points -5 (expected a whole number, 0 or more)',
    'Configuration name "profile signup" is used twice'
  ])
})

test('judgeConfigTable: the table shows the API page: name, value, Active/Inactive and ON/OFF', () => {
  const api = [e('Allow full tip', 'allow_full_tip', '0', false), e('user feedback\t', 'feedback', '20')]
  assert.deepEqual(judgeConfigTable(api, [['1', 'Allow full tip', '0', 'Inactive', 'OFF', ''], ['2', 'user feedback', '20', 'Active', 'ON', '']]), [])
  assert.deepEqual(judgeConfigTable(api, [['1', 'Allow full tip', '5', 'Active', 'OFF', '']]), [
    'The Configuration table shows 1 rows but the API page has 2',
    'Configuration "Allow full tip": the table shows value "5" but the API has "0"',
    'Configuration "Allow full tip": the table shows Active but the API status is off',
    'Configuration "user feedback" is in the API page but not in the table'
  ])
})

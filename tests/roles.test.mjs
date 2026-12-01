import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTreeRows, readRoleModules, parseSidebarItems, classifyPage, readSidebar, probeUrl } from '../src/admin/roles.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { fileURLToPath } from 'node:url'

test('parseTreeRows keeps the checked, enabled modules and reports the disabled (HQ-only) ones separately', () => {
  const rows = [
    { name: 'Dashboard', checked: true, disabled: false },
    { name: 'Franchise', checked: true, disabled: false },
    { name: 'Admin users', checked: false, disabled: true },
    { name: 'Feeds', checked: false, disabled: false }
  ]
  assert.deepEqual(parseTreeRows(rows), { granted: ['Dashboard', 'Franchise'], notGranted: ['Feeds'], hqOnly: ['Admin users'], scope: [] })
})

test('parseSidebarItems drops warehouse names under Warehouse and de-duplicates labels', () => {
  const items = ['Dashboard', 'Businesses', 'Warehouse', 'Sanjeev Nagar', 'Dashboard']
  assert.deepEqual(parseSidebarItems(items), ['Dashboard', 'Businesses', 'Warehouse'])
})

test('classifyPage tells a not-granted page, a sign-in redirect and a normal page apart', () => {
  assert.equal(classifyPage({ url: 'https://x/admin-users', text: 'You are not granted access to this module' }), 'blocked')
  assert.equal(classifyPage({ url: 'https://x/auth/sign-in', text: 'Sign in' }), 'signed-out')
  assert.equal(classifyPage({ url: 'https://x/admin-users', text: 'Roles | Admins | Add' }), 'loads')
})

test('readRoleModules opens the edit dialog, opens the module list, reads the tree and leaves without saving', async () => {
  const clicked = []
  const keys = []
  const dialog = {
    waitFor: async () => {},
    getByText: (re) => ({ count: async () => 1, first: () => ({ click: async () => clicked.push(String(re)) }) })
  }
  const s = {
    goto: async () => {},
    page: {
      waitForSelector: async () => {}, waitForTimeout: async () => {},
      locator: () => ({ first: () => dialog }),
      getByRole: (_r, { name }) => ({ click: async () => clicked.push(`button:${name}`) }),
      keyboard: { press: async (k) => keys.push(k) },
      evaluate: async (fn, arg) => {
        if (fn.name === 'CLICK_EDIT') return arg === 'Rayachoti-admin'
        if (fn.name === 'CLICK_NEXT') return false
        if (fn.name === 'TREE_ROWS') return [{ name: 'Dashboard', checked: true, disabled: false }, { name: 'Feeds', checked: false, disabled: false }]
        return null
      }
    }
  }
  const out = await readRoleModules(s, 'Rayachoti-admin')
  assert.deepEqual(out.granted, ['Dashboard'])
  assert.ok(clicked.some((c) => /more/.test(c)), 'the "+ N more" chip must be clicked to open the module list')
  assert.ok(!clicked.some((c) => /Save/.test(c)), 'the role must never be saved')
  assert.ok(keys.includes('Escape'))
})

test('readRoleModules names the role when it does not exist on any page', async () => {
  const s = { goto: async () => {}, page: { waitForSelector: async () => {}, waitForTimeout: async () => {}, evaluate: async (fn) => false } }
  await assert.rejects(readRoleModules(s, 'No-such-role'), /Role "No-such-role" was not found/)
})

test('readSidebar returns the sidebar item labels', async () => {
  const s = { page: { waitForSelector: async () => {}, evaluate: async () => ['Dashboard', 'Slots', 'Sanjeev Nagar'] } }
  assert.deepEqual(await readSidebar(s), ['Dashboard', 'Slots', 'Sanjeev Nagar'])
})

test('probeUrl opens the path and classifies what it finds', async () => {
  let url = 'about:blank'
  const s = {
    goto: async (p) => { url = `https://x${p}` },
    page: { url: () => url, waitForTimeout: async () => {}, evaluate: async () => 'You are not granted access' }
  }
  assert.equal(await probeUrl(s, '/admin-users'), 'blocked')
})

test('the role chain ships in chains/ and validates against the real vocabulary', () => {
  const chains = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
  assert.ok(chains.some((c) => c.id === 'role-to-visible-modules'))
})

import { readFileSync } from 'node:fs'
import { expectedSidebar } from '../src/admin/roles.mjs'
const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'))

test('the Rayachoti-admin role (live fixture) predicts exactly the sub-admin sidebar (live fixture)', () => {
  const expected = expectedSidebar(fx('role-parsed.json')).sort()
  const shown = parseSidebarItems(fx('sidebar-raw.json')).sort()
  assert.deepEqual(expected, shown)
})

test('expectedSidebar renames tree labels, adds parent groups only when a child is granted, and drops flags and warehouse scope', () => {
  const only = (granted, scope = []) => expectedSidebar({ granted, scope, notGranted: [], hqOnly: [] })
  assert.deepEqual(only(['Ratecard', 'Payment mode', 'Faqs']).sort(), ['Dashboard', 'FAQs', 'Master directory', 'Payment modes', 'Rate card'].sort())
  assert.ok(!only(['Franchise']).includes('Franchise'))
  assert.ok(!only(['Slots']).includes('Master directory') && !only(['Slots']).includes('Settlements'))
  assert.ok(only([], ['Kadapa']).includes('Warehouse'))
  assert.ok(only(['Customer issues users']).includes('Customer issues'))
})

test('parseSidebarItems splits a label glued to the next one (Cancellation reasonCancel Pickup orders)', () => {
  assert.deepEqual(parseSidebarItems(['Master directory', 'Cancellation reasonCancel Pickup orders', 'Cancel Pickup orders']), ['Master directory', 'Cancellation reason', 'Cancel Pickup orders'])
})

test('parseTreeRows puts the city and warehouse entries after the Warehouse row into scope', () => {
  const rows = [
    { name: 'Slots', checked: true, disabled: false },
    { name: 'Warehouse', checked: false, disabled: false },
    { name: 'Kadapa', checked: true, disabled: false },
    { name: 'Mumbai', checked: false, disabled: false }
  ]
  const out = parseTreeRows(rows)
  assert.deepEqual(out.granted, ['Slots'])
  assert.deepEqual(out.scope, ['Kadapa'])
})

test('classifyPage recognises the real block message "You have not been granted access to /path!"', () => {
  assert.equal(classifyPage({ url: 'https://x/admin-users', text: 'You have not been granted access to /admin-users!' }), 'blocked')
})

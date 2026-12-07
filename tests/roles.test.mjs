import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTreeRows, readRoleModules, parseSidebarItems, classifyPage, readSidebar, probeUrl, judgeAdminUsers, judgeAdminTable } from '../src/admin/roles.mjs'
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
      locator: () => ({ count: async () => 0, first: () => dialog }),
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
  const s = { goto: async () => {}, page: { waitForSelector: async () => {}, waitForTimeout: async () => {}, locator: () => ({ count: async () => 0 }), evaluate: async (fn) => false } }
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

import { setRoleModule } from '../src/admin/roles.mjs'

function fakeRoleSession({ toggle = true, hasSave = true } = {}) {
  const log = []
  const dialog = {
    waitFor: async () => {},
    getByText: (arg) => ({ count: async () => 1, first: () => ({ click: async () => log.push(`open-list:${arg}`) }) })
  }
  const state = { checked: false }
  const s = {
    goto: async () => {},
    page: {
      waitForSelector: async () => {}, waitForTimeout: async () => {},
      locator: () => ({ count: async () => 0, first: () => dialog }),
      getByRole: (_r, { name }) => ({ click: async () => { log.push(`button:${name}`) } }),
      keyboard: { press: async (k) => log.push(`key:${k}`) },
      evaluate: async (fn, arg) => {
        if (fn.name === 'CLICK_EDIT') return arg === 'Rayachoti-admin'
        if (fn.name === 'CLICK_NEXT') return false
        if (fn.name === 'SET_MODULE') { log.push(`set:${arg.name}:${arg.checked}`); const changed = state.checked !== arg.checked; state.checked = arg.checked; return { found: toggle, changed } }
        return null
      }
    }
  }
  return { s, log }
}

test('setRoleModule ticks one module in the role dialog and presses Save', async () => {
  const { s, log } = fakeRoleSession()
  const out = await setRoleModule(s, 'Rayachoti-admin', 'Feeds', true)
  assert.deepEqual(out, { changed: true })
  assert.ok(log.includes('set:Feeds:true'))
  assert.ok(log.indexOf('button:Save') > log.indexOf('set:Feeds:true'), 'Save comes after the change')
})

test('setRoleModule does not press Save when the module already has the wanted state', async () => {
  const { s, log } = fakeRoleSession()
  await setRoleModule(s, 'Rayachoti-admin', 'Feeds', true)
  log.length = 0
  const out = await setRoleModule(s, 'Rayachoti-admin', 'Feeds', true)
  assert.equal(out.changed, false)
  assert.ok(!log.includes('button:Save'))
})

test('setRoleModule names the module when it is not in the tree, and never saves', async () => {
  const { s, log } = fakeRoleSession({ toggle: false })
  await assert.rejects(setRoleModule(s, 'Rayachoti-admin', 'Nope', true), /Module "Nope" was not found/)
  assert.ok(!log.includes('button:Save'))
})

test('read-sidebar with fresh:true clears the session and signs in again before reading', async () => {
  const log = []
  const session = {
    context: { clearCookies: async () => log.push('clear') },
    goto: async (p) => { log.push(`goto:${p}`); if (log.filter((x) => x.startsWith('goto')).length === 1) throw Object.assign(new Error('Signed out'), { code: 'AUTH' }) },
    ensureLoggedIn: async () => log.push('login'),
    page: { waitForSelector: async () => {}, evaluate: async () => ['Dashboard', 'Feeds'] }
  }
  const out = await VOCABULARY['read-sidebar']({}, { fresh: true }, { session })
  assert.deepEqual(out, ['Dashboard', 'Feeds'])
  assert.deepEqual(log, ['clear', 'goto:/dashboard', 'login', 'goto:/dashboard'])
})

test('set-role-module is a data-changing hq verb and the role-edit chain restores the module in its cleanup', () => {
  assert.equal(VOCABULARY['set-role-module'].hq, true)
  const chain = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY).find((c) => c.id === 'role-edit-takes-effect')
  assert.equal(chain.needs.mutates, true)
  assert.equal(chain.cleanup[0].args.checked, false)
  assert.ok(chain.cleanup[0].how)
})

test('probeUrl retries once when the page load times out, and returns "timeout" if it times out twice', async () => {
  const timeout = () => Object.assign(new Error('Timeout 30000ms exceeded'), { name: 'TimeoutError' })
  let calls = 0
  const flaky = { goto: async () => { calls++; if (calls === 1) throw timeout() }, page: { url: () => 'https://x/p', waitForTimeout: async () => {}, evaluate: async () => 'Roles | Admins' } }
  assert.equal(await probeUrl(flaky, '/p'), 'loads')
  assert.equal(calls, 2)
  const dead = { goto: async () => { throw timeout() }, page: { url: () => 'x', waitForTimeout: async () => {}, evaluate: async () => '' } }
  assert.equal(await probeUrl(dead, '/p'), 'timeout')
})

test('opening a role waits for a slow-loading roles table instead of giving up on the first empty read', async () => {
  let looks = 0
  const dialog = { waitFor: async () => {}, getByText: () => ({ count: async () => 1, first: () => ({ click: async () => {} }) }) }
  const s = {
    goto: async () => {},
    page: {
      waitForSelector: async () => {}, waitForTimeout: async () => {}, keyboard: { press: async () => {} },
      locator: () => ({ count: async () => 0, first: () => dialog }),
      evaluate: async (fn, arg) => {
        if (fn.name === 'CLICK_EDIT') { looks++; return looks >= 4 }
        if (fn.name === 'CLICK_NEXT') return false
        if (fn.name === 'TREE_ROWS') return [{ name: 'Dashboard', checked: true, disabled: false }]
        return null
      }
    }
  }
  const out = await readRoleModules(s, 'Rayachoti-admin')
  assert.deepEqual(out.granted, ['Dashboard'])
  assert.ok(looks >= 4)
})

test('opening a role types its name into the Roles search box when there is one, so it is found whichever page it would be on', async () => {
  const log = []
  const dialog = { waitFor: async () => {}, getByText: () => ({ count: async () => 1, first: () => ({ click: async () => {} }) }) }
  const s = {
    goto: async () => {},
    page: {
      waitForSelector: async () => {}, waitForTimeout: async () => {}, keyboard: { press: async (k) => log.push(`key:${k}`) },
      locator: (sel) => (/search/i.test(sel) ? { count: async () => 1, first: () => ({ fill: async (v) => log.push(`search:${v}`) }) } : { count: async () => 0, first: () => dialog }),
      evaluate: async (fn) => {
        if (fn.name === 'CLICK_EDIT') { log.push('edit'); return log.includes('search:Rayachoti-admin') }
        if (fn.name === 'TREE_ROWS') return [{ name: 'Dashboard', checked: true, disabled: false }]
        return false
      }
    }
  }
  const out = await readRoleModules(s, 'Rayachoti-admin')
  assert.deepEqual(out.granted, ['Dashboard'])
  assert.ok(log.indexOf('search:Rayachoti-admin') < log.indexOf('edit'), 'the search must happen before the row is looked up')
})

const roleRows = [{ a_id: 'r1', a_role: 'pickup-admin' }, { a_id: 'r2', a_role: 'business-admin' }]
// assignedRoles[].id is an assignment id, not the role's a_id: the role is linked by name
const admin = (over) => ({ id: 'a1', name: 'Asha', email: 'asha@example.com', isBlocked: false, assignedRoles: [{ id: 'x1', adminType: 'pickup-admin' }], ...over })

test('judgeAdminUsers: a clean list passes; a role that no longer exists, a missing email, a repeated email and no role are problems', () => {
  assert.deepEqual(judgeAdminUsers({ admins: [admin(), admin({ id: 'a2', name: 'Ravi', email: 'ravi@example.com', assignedRoles: [{ id: 'x2', adminType: 'pickup-admin' }, { id: 'x3', adminType: 'business-admin' }] })], roles: roleRows }), [])
  assert.deepEqual(judgeAdminUsers({
    admins: [admin({ assignedRoles: [{ id: 'r1', adminType: 'old-role' }] }), admin({ id: 'a2', name: 'Ravi', email: '' }), admin({ id: 'a3', name: 'Asha 2', email: 'ASHA@example.com' }), admin({ id: 'a4', name: 'Nobody', email: 'n@example.com', assignedRoles: [] })],
    roles: roleRows
  }), [
    'Admin "Asha" holds role "old-role", which is not on the Roles tab (deleted or renamed)',
    'Admin "Ravi" has no valid email',
    'Admin "Asha 2" has the same email as another admin',
    'Admin "Nobody" has no role'
  ])
})

test('judgeAdminTable: the Admins table shows the API page: name, role names and Block for active / Unblock for blocked', () => {
  const api = [admin(), admin({ id: 'a2', name: 'Ravi', email: 'ravi@example.com', isBlocked: true, assignedRoles: [{ id: 'x2', adminType: 'pickup-admin' }, { id: 'x3', adminType: 'business-admin' }] })]
  const ui = [['1', 'Asha', 'asha@example.com', 'pickup-admin', '-', 'Block'], ['2', 'Ravi', 'ravi@example.com', 'pickup-admin, business-admin', '-', 'Unblock']]
  assert.deepEqual(judgeAdminTable(api, ui), [])
  const bad = [['1', 'Asha', 'asha@example.com', 'business-admin', '-', 'Unblock']]
  assert.deepEqual(judgeAdminTable(api, bad), [
    'The Admins table shows 1 rows but the API page has 2',
    'Admin "Asha": the table shows role(s) "business-admin" but the API has "pickup-admin"',
    'Admin "Asha": the table offers Unblock (blocked) but the API says active',
    'Admin "Ravi" is in the API page but not in the table'
  ])
})

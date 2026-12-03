import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compareViews, idsFromHref, readListStatus, warehouseFromLink, starsFromFills, isOccLoaded, readPickupCode, assignExecutive, readRatingStars } from '../src/admin/checks.mjs'
import { STATUS } from '../src/parsers.mjs'

const rows = JSON.parse(readFileSync(new URL('./fixtures/list-rows.json', import.meta.url), 'utf8')).rows

test('compareViews returns [] for equal objects', () => {
  assert.deepEqual(compareViews({ status: 'x', n: { a: 1 } }, { status: 'x', n: { a: 1 } }), [])
})

test('compareViews gives one message per differing key naming the key and both values', () => {
  const out = compareViews({ status: 'Order placed', stock: 1248, same: 1 }, { status: 'Order assigned', stock: 1208, same: 1 })
  assert.equal(out.length, 2)
  assert.ok(out.some((m) => m.includes('status') && m.includes('Order placed') && m.includes('Order assigned')), JSON.stringify(out))
  assert.ok(out.some((m) => m.includes('stock') && m.includes('1248') && m.includes('1208')), JSON.stringify(out))
})

test('compareViews reports a key that exists on only one side', () => {
  const out = compareViews({ a: 1 }, { a: 1, b: 2 })
  assert.equal(out.length, 1)
  assert.match(out[0], /b/)
})

test('idsFromHref parses the two ids from an OCC link', () => {
  assert.deepEqual(
    idsFromHref('/pickup-schedule/occ-info-details/812f334c-e29e-40c4-aaa0-8ba458da9305/d3a1df03-dc09-4383-8802-1f285de4b670'),
    { orderId: '812f334c-e29e-40c4-aaa0-8ba458da9305', slotId: 'd3a1df03-dc09-4383-8802-1f285de4b670' }
  )
  assert.equal(idsFromHref('/dashboard'), null)
})

/** A session whose page returns no rows for the first three reads and the real row on the fourth. */
function fakeSession(rowsByRead) {
  let reads = 0
  const slept = []
  const visited = []
  const page = {
    evaluate: async (fn) => (fn.name === 'ROWS' ? rowsByRead(++reads) : true),
    getByPlaceholder: () => ({ first: () => ({ count: async () => 1, fill: async () => {}, press: async () => {} }) }),
    waitForTimeout: async (ms) => { slept.push(ms) }
  }
  return { s: { page, goto: async (p) => { visited.push(p) }, ensureLoggedIn: async () => {} }, slept, visited, reads: () => reads }
}

test('readListStatus polls rather than sleeps: rows appear on the 4th evaluation', async () => {
  const { s, slept, visited } = fakeSession((n) => (n < 4 ? [] : [rows[0]]))
  const status = await readListStatus(s, { kind: 'Ongoing', mobile: '9000000001', slot: 'Evening' }, { intervalMs: 1, timeoutMs: 2000 })
  assert.equal(status, STATUS.ASSIGNED)
  assert.deepEqual(slept, [], 'no fixed waits')
  assert.deepEqual(visited, ['/pickup-schedule/list-pickup-schedule/Ongoing'])
})

test('readListStatus returns null at once for a list that loaded empty', async () => {
  const { s, reads } = fakeSession(() => ['No pickup orders found'])
  const status = await readListStatus(s, { kind: 'Ongoing', mobile: '9000000001', slot: 'Evening' }, { intervalMs: 1, timeoutMs: 2000 })
  assert.equal(status, null)
  assert.equal(reads(), 1)
})

test('readListStatus ignores rows for other customers', async () => {
  const other = '1 Rayachoti Trader 9848022338 2026-12-02 Tomorrow - - Rayachoti 516269 - - - Order placed View'
  const { s } = fakeSession((n) => (n < 2 ? [other] : [other, rows[3]]))
  const status = await readListStatus(s, { kind: 'Completed', mobile: '9000000001', slot: null }, { intervalMs: 1, timeoutMs: 2000 })
  assert.equal(status, STATUS.UNLOADED)
})

test('readListStatus signs in again once when the session was lost', async () => {
  let gotos = 0
  let logins = 0
  const page = {
    evaluate: async (fn) => (fn.name === 'ROWS' ? [rows[1]] : true),
    waitForTimeout: async () => {},
    getByPlaceholder: () => ({ first: () => ({ count: async () => 1, fill: async () => {}, press: async () => {} }) })
  }
  const s = {
    page,
    ensureLoggedIn: async () => { logins++ },
    goto: async () => { if (++gotos === 1) throw Object.assign(new Error('signed out'), { code: 'AUTH' }) }
  }
  const status = await readListStatus(s, { kind: 'Ongoing', mobile: '9000000001', slot: 'Evening' }, { intervalMs: 1, timeoutMs: 2000 })
  assert.equal(status, STATUS.ARRIVED)
  assert.equal(logins, 1)
})

test('warehouseFromLink reads the warehouse name and id from a sidebar link', () => {
  assert.deepEqual(
    warehouseFromLink({ text: 'Sanjeev Nagar', href: '/warhouse-and-manager/warhouse-details/2899a3a5-17c6-424f-8069-f2f612d58ac1' }),
    { name: 'Sanjeev Nagar', id: '2899a3a5-17c6-424f-8069-f2f612d58ac1' }
  )
  assert.equal(warehouseFromLink({ text: 'Dashboard', href: '/dashboard' }), null)
})

test('starsFromFills counts only the yellow filled stars', () => {
  assert.equal(starsFromFills(['#fadb14', '#fadb14', '#fadb14', '#fadb14', '#fadb14']), 5)
  assert.equal(starsFromFills(['#FADB14', '#fadb14', 'none', '#d9d9d9']), 2)
  assert.equal(starsFromFills([]), 0)
})

const occText = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8')

test('isOccLoaded is true for the page of a freshly placed order and for a closed one, false while loading', () => {
  assert.equal(isOccLoaded(occText('occ-placed.txt')), true)
  assert.equal(isOccLoaded(occText('occ-after-close.txt')), true)
  assert.equal(isOccLoaded(''), false)
  assert.equal(isOccLoaded('Loading... | Please wait'), false)
})

test('readPickupCode works on the page of a placed order, which has no money section yet', async () => {
  let call = 0
  const page = { evaluate: async () => (++call === 1 ? occText('occ-placed.txt') : '5442') }
  const s = { page, goto: async () => {}, ensureLoggedIn: async () => {} }
  const code = await readPickupCode(s, { orderId: 'o', slotId: 's' }, { timeoutMs: 500, intervalMs: 1 })
  assert.equal(code, '5442')
})

/**
 * Fake OCC page for the assign interaction. `leaveOn` says when the app leaves the order page:
 * 'option' (selecting the executive assigns at once), or the number of the Assign click that works.
 */
function fakeAssignPage({ leaveOn }) {
  const st = { url: 'https://x/pickup-schedule/occ-info-details/o/s', clicks: 0, events: [], selectPresent: true }
  const chain = (label, extra = {}) => {
    const o = { filter: () => o, first: () => o, click: async () => { st.events.push(`click:${label}`); extra.onClick?.() }, ...extra }
    return o
  }
  const leave = () => { st.url = 'https://x/pickup-schedule/list-pickup-schedule/Ongoing' }
  const page = {
    url: () => st.url,
    waitForTimeout: async () => {},
    getByText: () => { throw new Error('must not wait on text: the stepper label "Pickup executive assigned" matches it at once') },
    // While the executive dropdown is open (and after), the page content is hidden from role lookups, so the
    // Assign button cannot be found with getByRole; a CSS lookup still finds it. (Seen live.)
    locator: (sel) => {
      if (sel === 'button') {
        return {
          filter: () => chain('button:Assign', {
            isVisible: async () => st.url.includes('occ-info-details') && st.selectPresent,
            onClick: () => { st.clicks++; if (st.clicks === leaveOn) leave() }
          })
        }
      }
      return chain(sel)
    },
    getByRole: (role, opts) => {
      if (role === 'combobox') return chain('combobox', { count: async () => (st.selectPresent ? 1 : 0) })
      if (role === 'option') return chain(`option:${opts.name}`, { onClick: () => { if (leaveOn === 'option') leave(); if (leaveOn === 'in-place') st.selectPresent = false } })
      if (role === 'button') throw new Error('role lookup cannot see the Assign button while the dropdown is open')
      return chain(role)
    }
  }
  return { st, s: { page, goto: async () => {}, ensureLoggedIn: async () => {} } }
}
const FAST = { timeoutMs: 400, intervalMs: 1 }

test('assignExecutive: when selecting the executive assigns at once, it does not click Assign', async () => {
  const { st, s } = fakeAssignPage({ leaveOn: 'option' })
  await assignExecutive(s, { orderId: 'o', slotId: 's', name: 'sameer' }, FAST)
  assert.equal(st.clicks, 0)
  assert.ok(st.events.includes('click:option:sameer'))
})

test('assignExecutive: when the executive is assigned in place (the select disappears, the page stays), it does not click Assign', async () => {
  const { st, s } = fakeAssignPage({ leaveOn: 'in-place' })
  await assignExecutive(s, { orderId: 'o', slotId: 's', name: 'sameer' }, FAST)
  assert.equal(st.clicks, 0)
  assert.ok(st.url.includes('occ-info-details'))
})

test('assignExecutive: presses Assign once when that is what makes the app leave the page', async () => {
  const { st, s } = fakeAssignPage({ leaveOn: 1 })
  await assignExecutive(s, { orderId: 'o', slotId: 's', name: 'sameer' }, FAST)
  assert.equal(st.clicks, 1)
})

test('assignExecutive: presses Assign again when the first press was ignored', async () => {
  const { st, s } = fakeAssignPage({ leaveOn: 2 })
  await assignExecutive(s, { orderId: 'o', slotId: 's', name: 'sameer' }, FAST)
  assert.equal(st.clicks, 2)
})

test('assignExecutive: gives up after three presses and says what it was waiting for', async () => {
  const { st, s } = fakeAssignPage({ leaveOn: 99 })
  await assert.rejects(assignExecutive(s, { orderId: 'o', slotId: 's', name: 'sameer' }, FAST), /Timed out after 400 ms waiting for the app to leave the order page after Assign/)
  assert.equal(st.clicks, 3)
})

test('readRatingStars waits for the money and rating sections, not just the customer section', async () => {
  let call = 0
  const page = {
    evaluate: async () => {
      call++
      if (call === 1) return occText('occ-placed.txt') // customer section only: rating section not rendered yet
      if (call === 2) return occText('occ-after-close.txt') // fully rendered
      return ['#fadb14', '#fadb14', '#fadb14', '#fadb14', '#fadb14']
    }
  }
  const s = { page, goto: async () => {}, ensureLoggedIn: async () => {} }
  assert.equal(await readRatingStars(s, { orderId: 'o', slotId: 's' }, { timeoutMs: 500, intervalMs: 1 }), 5)
})

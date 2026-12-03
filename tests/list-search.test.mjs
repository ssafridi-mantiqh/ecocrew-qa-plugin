import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readListStatus } from '../src/admin/checks.mjs'

// The live list shows only its first 100 orders (oldest first) until the Search box narrows it on the server.
function searchableList({ others, mine }) {
  let searched = null
  const log = []
  return {
    log,
    persona: 'superAdmin',
    goto: async (p) => { log.push(`goto ${p}`) },
    page: {
      url: () => 'https://x/pickup-schedule/list-pickup-schedule/Ongoing',
      waitForTimeout: async () => {},
      getByPlaceholder: (name) => ({ first: () => ({
        count: async () => (name === 'Search' ? 1 : 0),
        fill: async (v) => { searched = v; log.push(`fill ${v}`) },
        press: async (k) => { log.push(`press ${k}`) }
      }) }),
      evaluate: async (fn) => {
        if (fn.name === 'ROWS') return searched === '8190845416' ? mine : others
        return true
      }
    }
  }
}
const row = (mobile, status) => `1 Name ${mobile} ₹100 2026-12-04 Amby 8369614661 Upi - - ${status} View`
const hundred = Array.from({ length: 100 }, (_, i) => row(`90000${String(10000 + i)}`, 'Order placed'))

test('readListStatus searches the list by the customer mobile, so a new order is found among hundreds', async () => {
  const s = searchableList({ others: hundred, mine: [row('8190845416', 'Order placed')] })
  const status = await readListStatus(s, { kind: 'Ongoing', mobile: '8190845416', slot: 'Morning' }, { timeoutMs: 300, intervalMs: 5 })
  assert.match(status, /placed/i)
  assert.deepEqual(s.log.filter((l) => /^(fill|press)/.test(l)), ['fill 8190845416', 'press Enter'])
})

test('readListStatus is null when the searched list has no row for the customer', async () => {
  const s = searchableList({ others: hundred, mine: [row('9111111111', 'Order placed')] })
  assert.equal(await readListStatus(s, { kind: 'Ongoing', mobile: '8190845416', slot: 'Morning' }, { timeoutMs: 120, intervalMs: 5 }), null)
})

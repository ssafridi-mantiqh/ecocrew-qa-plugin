import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readExecutiveName } from '../src/admin/checks.mjs'

// a session whose executive list has two pages; the wanted executive is on the second
function pagedSession(pages) {
  let page = 0
  return {
    persona: 'superAdmin',
    goto: async () => {},
    page: {
      waitForSelector: async () => {},
      waitForTimeout: async () => {},
      url: () => 'https://x/master-directory/pickup-executives/list-pickup-executives',
      evaluate: async (fn) => {
        if (fn.name === 'EXECUTIVE_ROWS') return pages[page]
        if (fn.name === 'CLICK_NEXT') { if (page + 1 < pages.length) { page++; return true } return false }
        return null
      }
    }
  }
}
const row = (name, mobile) => ['1', name, mobile, 'x', 'Active']

test('readExecutiveName finds an executive that is not on the first page of the list', async () => {
  const s = pagedSession([[row('Amby', '9000000012')], [row('QA Franchise Executive', '9000012345')]])
  assert.equal(await readExecutiveName(s, '9000012345', { timeoutMs: 200, intervalMs: 5 }), 'QA Franchise Executive')
})

test('readExecutiveName still says so when no page has the executive', async () => {
  const s = pagedSession([[row('Amby', '9000000012')], [row('Other', '9111111111')]])
  await assert.rejects(() => readExecutiveName(s, '9000012345', { timeoutMs: 100, intervalMs: 5 }), /9000012345/)
})

import { executiveListed } from '../src/preflight.mjs'

test('preflight finds the executive on a later page of the list', async () => {
  const s = pagedSession([[row('Amby', '9000000012')], [row('QA Franchise Executive', '9000012345')]])
  assert.equal(await executiveListed(s, '9000012345'), true)
})

test('preflight says the executive is missing when no page has it, and when the list never loads', async () => {
  assert.equal(await executiveListed(pagedSession([[row('Amby', '9000000012')]]), '9000012345'), false)
  const empty = pagedSession([[]])
  empty.page.waitForSelector = async () => { const e = new Error('page.waitForSelector: Timeout 30000ms exceeded.'); e.name = 'TimeoutError'; throw e }
  assert.equal(await executiveListed(empty, '9000012345'), false)
})

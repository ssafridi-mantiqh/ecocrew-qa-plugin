/** Generic list-page checks: the page shows a table or an empty state, a second page differs from the first, and search finds a value that exists. */

/** The first word of 4+ letters from the first row (skips numbers, money and phone numbers), or null. */
export function pickSearchTerm(rows) {
  for (const cell of rows[0] ?? []) {
    const word = /[A-Za-z][A-Za-z]{3,}/.exec(String(cell))
    if (word) return word[0]
  }
  return null
}

function LIST_ROWS() {
  return [...document.querySelectorAll('main tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)')]
    .map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))
    .filter((cells) => cells.length > 2)
}
function HAS_EMPTY_STATE() { return !!document.querySelector('main .ant-empty, main .ant-table-placeholder') }
function CLICK_NEXT() {
  const next = document.querySelector('.ant-pagination-next:not(.ant-pagination-disabled)')
  if (!next) return false
  next.click()
  return true
}

const SEARCH_BOX = 'main input[placeholder*="earch" i], main input[type="search"]:not([id*="rc_select"])'

/** Problems found on one list page (empty list = fine). A missing search box or a single page is not a problem. */
export async function checkListBasics(s, path, stats = { pages: 0, withRows: 0, paged: 0, searched: 0 }) {
  const problems = []
  stats.pages++
  const open = async () => {
    try {
      await s.goto(path)
      return null
    } catch (err) {
      return err
    }
  }
  let failure = await open()
  if (failure?.code === 'AUTH' && s.ensureLoggedIn) {
    // the session can expire in the middle of a long list of pages: sign in again and retry once
    await s.ensureLoggedIn()
    failure = await open()
  }
  if (failure) {
    if (failure.code === 'AUTH') return [`${path}: signed out`]
    return [`${path}: did not load (${String(failure.message).slice(0, 60)})`]
  }
  const ready = await s.page.waitForSelector('main tbody tr:not(.ant-table-measure-row) td, main .ant-empty, main .ant-table-placeholder', { timeout: 45000 }).then(() => true, () => false)
  if (!ready) return [`${path}: no table or empty state appeared`]
  await s.page.waitForTimeout(1500)
  const first = await s.page.evaluate(LIST_ROWS)
  if (!first.length) return problems // an empty list: nothing more to check
  stats.withRows++
  if (await s.page.evaluate(CLICK_NEXT)) {
    stats.paged++
    await s.page.waitForTimeout(2500)
    const second = await s.page.evaluate(LIST_ROWS)
    if (JSON.stringify(second) === JSON.stringify(first)) problems.push(`${path}: page 2 shows the same rows as page 1`)
    await s.goto(path)
    await s.page.waitForSelector('main tbody tr:not(.ant-table-measure-row) td', { timeout: 45000 }).catch(() => {})
    await s.page.waitForTimeout(1500)
  }
  const term = pickSearchTerm(first)
  const box = s.page.locator(SEARCH_BOX)
  if (term && (await box.count()) > 0) {
    stats.searched++
    await box.first().fill(term)
    await s.page.keyboard.press('Enter')
    await s.page.waitForTimeout(3500)
    const found = await s.page.evaluate(LIST_ROWS)
    if (!found.some((r) => r.join(' ').toLowerCase().includes(term.toLowerCase()))) problems.push(`${path}: search for "${term}" found nothing although a row contains it`)
    await box.first().clear?.()
  }
  return problems.map((m) => (m.startsWith(path) ? m : `${path}: ${m}`))
}

/** Generic scenario checks a Web Admin tester runs on every page. Judging is pure (tested offline); the page driving is thin. */
import { classifyPage } from './roles.mjs'

export const SEARCH_PROBES = [
  { name: 'no-match', value: 'zzqa-no-such-record-91827' },
  { name: 'upper-case', value: 'ABC' },
  { name: 'spaces-only', value: '   ' },
  { name: 'long', value: 'a'.repeat(200) },
  { name: 'special-chars', value: `%_'"<>&\\/` }
]

const clip = (t) => String(t).replace(/\s+/g, ' ').slice(0, 80)

/** Problems after reloading a page that had content before. */
export function judgeRefresh({ path, before, afterUrl, after, pageErrors = [] }) {
  const out = []
  if (classifyPage({ url: afterUrl, text: after }) === 'signed-out') return [`${path}: signed out after refresh`]
  if (String(after).trim().length < 10 && String(before).trim().length >= 10) out.push(`${path}: blank page after refresh (it had content before)`)
  for (const e of pageErrors) out.push(`${path}: page error after refresh: ${clip(e)}`)
  return out
}

/** Problems when every API call fails: the app should still show its shell, and never throw a page error. */
export function judgeApiFailure({ path, shellVisible, text, pageErrors = [] }) {
  const out = []
  if (!shellVisible || String(text).trim().length < 3) out.push(`${path}: blank or no app shell when the API fails`)
  for (const e of pageErrors) out.push(`${path}: page error when the API fails: ${clip(e)}`)
  return out
}

/** After the session is cleared, a protected page must send the person to sign-in. */
export function judgeSessionExpiry({ path, landedOn }) {
  return landedOn.includes('/auth/sign-in') ? [] : [`${path}: still open without a session (landed on ${landedOn})`]
}

/** Routes for sidebar labels the route map knows; routes with :parameters need a record and are skipped. */
export function pathsForLabels(labels, routes) {
  return [...new Set(labels.map((l) => routes[l]).filter((p) => p && !p.includes(':')))]
}

/** Problems after one search probe on a list page. */
export function judgeSearchProbe({ path, probe, rowsAfter, shellVisible, pageErrors = [], boxCount = 1 }) {
  const out = []
  if (!shellVisible) out.push(`${path}: the page broke after searching for "${probe.name}"`)
  for (const e of pageErrors) out.push(`${path}: page error after searching for "${probe.name}": ${clip(e)}`)
  if (probe.name === 'no-match' && rowsAfter > 0 && boxCount === 1) out.push(`${path}: a search that matches nothing still shows ${rowsAfter} rows`)
  return out
}

function PAGE_TEXT() { return (document.querySelector('main') || document.body).innerText }
const SHELL = '.ant-select-selection-item, aside'

/** Opens each path, reloads it, and reports blank pages, sign-outs and page errors. */
export async function checkRefreshSafe(s, paths) {
  const problems = []
  for (const path of paths) {
    const errors = []
    const onError = (e) => errors.push(String(e?.message ?? e))
    s.page.on('pageerror', onError)
    try {
      await s.goto(path)
      await s.page.waitForTimeout(1500)
      const before = await s.page.evaluate(PAGE_TEXT)
      await s.page.reload()
      await s.page.waitForSelector(SHELL, { timeout: 30000 }).catch(() => {})
      await s.page.waitForTimeout(1500)
      problems.push(...judgeRefresh({ path, before, afterUrl: s.page.url(), after: await s.page.evaluate(PAGE_TEXT), pageErrors: errors }))
    } catch (err) {
      problems.push(`${path}: ${err.code === 'AUTH' ? 'signed out' : `did not load (${clip(err.message)})`}`)
    } finally {
      s.page.off('pageerror', onError)
    }
  }
  return problems
}

/** Answers every call to the API host with HTTP 500 and checks the page copes. `apiBase` comes from the run (configured or detected). */
export async function checkApiFailureHandled(s, paths, apiBase) {
  if (!apiBase) throw new Error('The API base is not known, so API failures cannot be simulated. Pass --api <apiBase>.')
  const problems = []
  const origin = new URL(apiBase).origin
  const pattern = (url) => url.origin === origin && url.pathname.startsWith(new URL(apiBase).pathname) && !/\/auth\//.test(url.pathname)
  for (const path of paths) {
    const errors = []
    const onError = (e) => errors.push(String(e?.message ?? e))
    s.page.on('pageerror', onError)
    await s.page.route(pattern, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"status":"ERROR","message":"simulated by ecocrew-qa"}' }))
    try {
      await s.page.goto(`${s.baseUrl}${path}`)
      await s.page.waitForTimeout(3000)
      const shellVisible = (await s.page.locator(SHELL).count()) > 0
      problems.push(...judgeApiFailure({ path, shellVisible, text: await s.page.evaluate(PAGE_TEXT), pageErrors: errors }))
    } finally {
      await s.page.unroute(pattern)
      s.page.off('pageerror', onError)
    }
  }
  await s.goto('/dashboard').catch(() => {})
  return collapseBlankPages(problems, paths.length)
}

/** If every page tried was blank, say so once. */
export function collapseBlankPages(problems, tried) {
  const blank = problems.filter((p) => /blank or no app shell/.test(p))
  if (tried > 1 && blank.length === tried && problems.length === tried) return [`Every page (${tried} of ${tried} tried) is blank, with no app shell, when the API fails; first seen on ${blank[0].split(':')[0]}`]
  return problems
}

/**
 * Opens protected pages without the login's cookies and checks each sends the person to sign-in. Uses a throwaway context, so the
 * run stays signed in (it used to clear the run's own cookies and sign in again after every page).
 */
export async function checkSessionExpiry(s, paths) {
  const problems = []
  const spare = await s.signedOutPage()
  try {
    for (const path of paths) {
      await spare.page.goto(`${s.baseUrl}${path}`)
      await spare.page.waitForTimeout(3000)
      problems.push(...judgeSessionExpiry({ path, landedOn: spare.page.url() }))
    }
  } finally {
    await spare.close()
  }
  return problems
}

const SEARCH_BOX = 'main input[placeholder*="earch" i], main input[type="search"]:not([id*="rc_select"])'
/** Number of real data rows: custom empty-state rows ("No pickup orders found", "No data") do not count. */
export function countDataRows(texts) {
  return texts.filter((t) => !/^\s*no\b[^]{0,60}\b(found|data|records?|results?)\b\s*\.?\s*$/i.test(t)).length
}
function ROW_TEXTS() { return [...document.querySelectorAll('main tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()) }

/** Tries each search probe on every list page that has a search box (pages without one are not a problem). */
export async function checkSearchProbes(s, paths) {
  const problems = []
  for (const path of paths) {
    try { await s.goto(path) } catch { continue }
    const box = s.page.locator(SEARCH_BOX)
    if ((await box.count()) === 0) continue
    for (const probe of SEARCH_PROBES) {
      const errors = []
      const onError = (e) => errors.push(String(e?.message ?? e))
      s.page.on('pageerror', onError)
      try {
        await box.first().fill(probe.value)
        await s.page.keyboard.press('Enter')
        // the list refreshes a little after Enter: wait (up to 9 s) for a no-match search to settle on zero rows
        let rowsAfter = 0
        for (let waited = 0; waited < 9000; waited += 1500) {
          await s.page.waitForTimeout(1500)
          rowsAfter = countDataRows(await s.page.evaluate(ROW_TEXTS))
          if (probe.name !== 'no-match' || rowsAfter === 0) break
        }
        problems.push(...judgeSearchProbe({ path, probe, rowsAfter, shellVisible: (await s.page.locator(SHELL).count()) > 0, pageErrors: errors, boxCount: await box.count() }))
      } finally {
        s.page.off('pageerror', onError)
      }
    }
  }
  return problems
}

/** True once the table shows real rows or an empty-state row (blank skeleton rows are still loading). */
export function hasSettledRows(texts) {
  return texts.some((t) => String(t).trim() !== '')
}

/** Problems after applying one filter option to a list page. */
export function judgeFilterApply({ path, filter, option, before, after, shellVisible, pageErrors = [], shown = true }) {
  const out = []
  const who = `${path}: filter ${filter} = ${option}`
  if (!shellVisible) out.push(`${who}: the page broke`)
  for (const e of pageErrors) out.push(`${who}: page error: ${clip(e)}`)
  if (after > before) out.push(`${who}: shows ${after} rows, more than the ${before} before filtering`)
  if (!shown) out.push(`${who}: the filter does not show the choice that was made`)
  return out
}

const FILTERS = 'main .ant-filter-select-trigger, main .ant-select:not(.ant-pagination .ant-select)'
const OPTIONS = '.ant-select-dropdown-replica .ant-select-item, .ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option'
function ROW_TEXTS_ALL() { return [...document.querySelectorAll('main tbody tr:not(.ant-table-measure-row)')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()) }

/** Waits until the table has real rows or an empty-state row AND that has stayed the same for 3 reads (a list can flash "No data" before it fills in). */
async function waitSettled(page, timeoutMs = 40000, stableReads = 3) {
  let last = null
  let same = 0
  for (let waited = 0; waited < timeoutMs; waited += 1000) {
    const now = await page.evaluate(ROW_TEXTS_ALL)
    if (hasSettledRows(now)) {
      const key = JSON.stringify(now)
      same = key === last ? same + 1 : 1
      last = key
      if (same >= stableReads) return true
    } else { last = null; same = 0 }
    await page.waitForTimeout(1000)
  }
  return false
}

/**
 * For each filter on each list page: open it, take the first option, and check the list narrows (or empties), the page survives
 * and the filter shows the choice; then reload so the next filter starts clean. Read-only. Pages without filters are skipped.
 */
export async function checkListFilters(s, paths, { maxFilters = 4 } = {}) {
  const problems = []
  const stats = { pages: 0, filters: 0, applied: 0, trail: [], skipped: [] }
  for (const path of paths) {
    try { await s.goto(path) } catch { stats.skipped.push(`${path}: did not load`); continue }
    if (!(await waitSettled(s.page))) { stats.skipped.push(`${path}: list never settled`); continue }
    const total = Math.min(await s.page.locator(FILTERS).count(), maxFilters)
    if (!total) { stats.skipped.push(`${path}: no filters`); continue }
    stats.pages++
    for (let i = 0; i < total; i++) {
      const trigger = s.page.locator(FILTERS).nth(i)
      const label = (await trigger.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 30) || `filter ${i + 1}`
      const errors = []
      const onError = (e) => errors.push(String(e?.message ?? e))
      s.page.on('pageerror', onError)
      try {
        stats.filters++
        const before = countDataRows(await evalAfterNavigation(s.page, ROW_TEXTS_ALL))
        // a filter that is hidden or disabled on this page (some depend on another filter) is skipped with the reason, not reported as broken
        if (!(await trigger.isVisible().catch(() => false)) || !(await trigger.isEnabled().catch(() => false))) { stats.skipped.push(`${path}: ${label} is hidden or disabled`); stats.filters--; continue }
        await trigger.click({ timeout: 10000 })
        await s.page.waitForTimeout(1200)
        const option = s.page.locator(OPTIONS).first()
        if ((await option.count()) === 0) { await s.page.keyboard.press('Escape'); continue }
        const optionText = (await option.innerText()).replace(/\s+/g, ' ').trim()
        await option.click()
        await s.page.waitForTimeout(1500)
        await waitSettled(s.page, 25000)
        const after = countDataRows(await evalAfterNavigation(s.page, ROW_TEXTS_ALL))
        const nowText = (await trigger.innerText().catch(() => '')).replace(/\s+/g, ' ').trim()
        stats.applied++
        stats.trail.push(`${path} ${label} = ${optionText}: ${before} -> ${after} rows`)
        problems.push(...judgeFilterApply({ path, filter: label, option: optionText, before, after, shellVisible: (await s.page.locator(SHELL).count()) > 0, pageErrors: errors, shown: nowText !== label || nowText.includes(optionText) }))
      } catch (err) {
        problems.push(`${path}: filter ${label}: could not be exercised (${clip(err.message)})`)
      } finally {
        s.page.off('pageerror', onError)
      }
      try { await s.goto(path); await waitSettled(s.page) } catch { break }
    }
  }
  s.filterStats = stats
  return problems
}

/** page.evaluate that waits and tries again when the page navigates while it is being read (the app redirects shortly after loading). */
export async function evalAfterNavigation(page, fn, { tries = 4 } = {}) {
  for (let i = 1; ; i++) {
    try { return await page.evaluate(fn) } catch (err) {
      if (!/context was destroyed|navigation/i.test(String(err.message)) || i >= tries) throw err
      await page.waitForTimeout(1500)
    }
  }
}

/** Every sidebar label whose route is `path` (several labels can share one route). */
export const labelsForPath = (path, routes) => Object.entries(routes).filter(([, p]) => p === path).map(([label]) => label)

/** A page needs a title. */
export function judgeTitle({ path, title }) {
  return String(title).trim() ? [] : [`${path}: the page has no title`]
}

/** The sidebar item that is lit up must be the page being shown. A route the sidebar does not list cannot be judged. */
export function judgeSidebarHighlight({ path, activeLabels, expectedLabels }) {
  if (!expectedLabels.length) return []
  if (!activeLabels.length) return [`${path}: no sidebar item is highlighted (expected ${expectedLabels.join(' or ')})`]
  return activeLabels.some((l) => expectedLabels.includes(l)) ? [] : [`${path}: the sidebar highlights "${activeLabels.join(', ')}" but this is ${expectedLabels.join(' or ')}`]
}

/** After opening `from` then `to`: Back must return to `from`, Forward to `to`, and the app must still be on screen each time. */
export function judgeHistory({ from, to, backPath, backShell, forwardPath, forwardShell }) {
  const out = []
  if (backPath !== from) out.push(`Back from ${to} went to ${backPath}, not ${from}`)
  else if (!backShell) out.push(`${from}: blank after Back`)
  if (forwardPath !== to) out.push(`Forward went to ${forwardPath}, not ${to}`)
  else if (!forwardShell) out.push(`${to}: blank after Forward`)
  return out
}

const ACTIVE_ITEMS = () => [...document.querySelectorAll('li.ec-sider-item-selected')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)

/** Title and sidebar highlight on each page, then Back/Forward across the first few neighbouring pairs. Read-only. */
export async function checkNavigation(s, paths, routes, { pairs = 4 } = {}) {
  const problems = []
  for (const path of paths) {
    try {
      await s.goto(path)
      await s.page.waitForSelector(SHELL, { timeout: 30000 }).catch(() => {})
      await s.page.waitForTimeout(1200)
      problems.push(...judgeTitle({ path, title: await s.page.title() }))
      problems.push(...judgeSidebarHighlight({ path, activeLabels: await s.page.evaluate(ACTIVE_ITEMS), expectedLabels: labelsForPath(path, routes) }))
    } catch (err) {
      problems.push(`${path}: ${err.code === 'AUTH' ? 'signed out' : `did not load (${clip(err.message)})`}`)
    }
  }
  const shell = async () => (await s.page.locator(SHELL).count()) > 0 && String(await s.page.evaluate(PAGE_TEXT)).trim().length >= 10
  for (let i = 0; i + 1 < paths.length && i < pairs; i++) {
    const [from, to] = [paths[i], paths[i + 1]]
    try {
      await s.goto(from)
      await s.goto(to)
      await s.page.goBack()
      await s.page.waitForTimeout(2000)
      const backPath = new URL(s.page.url()).pathname
      const backShell = await shell()
      await s.page.goForward()
      await s.page.waitForTimeout(2000)
      problems.push(...judgeHistory({ from, to, backPath, backShell, forwardPath: new URL(s.page.url()).pathname, forwardShell: await shell() }))
    } catch (err) {
      problems.push(`Back/Forward between ${from} and ${to}: ${clip(err.message)}`)
    }
  }
  return problems
}

/** One problem per page listing the inputs a screen reader could not name. */
export function judgeLabels({ path, unlabelled }) {
  if (!unlabelled.length) return []
  const n = unlabelled.length
  return [`${path}: ${n} input${n === 1 ? ' has' : 's have'} no label, placeholder or aria-label: ${unlabelled.slice(0, 5).join('; ')}`]
}

/** Pressing Tab must move focus through the page's controls (a few are enough: it is a smoke check, not a full audit). */
export function judgeKeyboard({ path, controls, reached }) {
  const need = Math.min(controls, 3)
  return reached >= need ? [] : [`${path}: pressing Tab reached ${reached} of ${controls} controls`]
}

function UNLABELLED_INPUTS() {
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' }
  const named = (e) => e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.getAttribute('placeholder') || e.getAttribute('title') || (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)) || e.closest('label') || e.closest('.ant-select, .ant-picker')?.getAttribute('aria-label')
  return [...document.querySelectorAll('main input, main textarea, main select')]
    .filter((e) => !['hidden', 'checkbox', 'radio', 'file'].includes(e.type) && !e.className.includes?.('ant-select-selection-search-input') && !e.closest('.ant-select, .ant-picker, .ant-pagination') && visible(e) && !named(e))
    .map((e) => `${e.tagName.toLowerCase()}${e.type ? `[type=${e.type}]` : ''} near "${(e.closest('.ant-form-item, div')?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 25)}"`)
}

/** On each page: inputs without a name, and whether Tab moves through the controls. Read-only. */
export async function checkA11yBasics(s, paths) {
  const problems = []
  for (const path of paths) {
    try {
      await s.goto(path)
      await s.page.waitForSelector(SHELL, { timeout: 30000 }).catch(() => {})
      await s.page.waitForTimeout(1500)
      problems.push(...judgeLabels({ path, unlabelled: await s.page.evaluate(UNLABELLED_INPUTS) }))
      const controls = await s.page.locator('main button:visible, main a[href]:visible, main input:visible, main select:visible').count()
      const seen = new Set()
      await s.page.evaluate(() => document.activeElement?.blur?.())
      for (let i = 0; i < 8; i++) {
        await s.page.keyboard.press('Tab')
        seen.add(await s.page.evaluate(() => { const a = document.activeElement; return a && a !== document.body ? `${a.tagName}|${a.id}|${(a.innerText || a.getAttribute('aria-label') || a.name || '').slice(0, 20)}|${a.getBoundingClientRect().top | 0}` : '' }))
      }
      seen.delete('')
      problems.push(...judgeKeyboard({ path, controls, reached: seen.size }))
    } catch (err) {
      problems.push(`${path}: ${err.code === 'AUTH' ? 'signed out' : `did not load (${clip(err.message)})`}`)
    }
  }
  return problems
}

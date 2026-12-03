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

/** Clears the cookies and checks protected pages send the person to sign-in; signs in again afterwards. */
export async function checkSessionExpiry(s, paths) {
  const problems = []
  for (const path of paths) {
    await s.context.clearCookies()
    try {
      await s.page.goto(`${s.baseUrl}${path}`)
      await s.page.waitForTimeout(3000)
      problems.push(...judgeSessionExpiry({ path, landedOn: s.page.url() }))
    } finally {
      await s.ensureLoggedIn()
    }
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

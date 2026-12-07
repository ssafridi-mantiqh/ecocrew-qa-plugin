/**
 * The API calls a page makes itself, captured so a check can compare the screen with exactly what the page received, and
 * re-sent (same authorization) with other parameters, e.g. one large page instead of ten rows. Read-only: GETs only.
 */

/** The captured url with part of its path replaced (`replace: [from, to]`, e.g. a sibling resource) and/or query values set. */
export function withParams(url, { replace, params = {} } = {}) {
  const u = new URL(url)
  if (replace) {
    if (!u.pathname.includes(replace[0])) throw new Error(`${u.pathname} has no "${replace[0]}" to replace`)
    u.pathname = u.pathname.replace(replace[0], replace[1])
    u.search = ''
  }
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v))
  return u.toString()
}

/**
 * The next GET response matching `test`, with its JSON body and authorization. A page that reloads right after a request loses that
 * body ("No resource with given identifier"), so a lost body means: take the next matching response, until `timeout`.
 */
async function nextJson(page, test, timeout) {
  const end = Date.now() + timeout
  for (;;) {
    const res = await page.waitForResponse((r) => r.request().method() === 'GET' && test(r.url()), { timeout: Math.max(1000, end - Date.now()) })
    try { return [res, await res.json(), (await res.request().allHeaders()).authorization] } catch (err) {
      if (!/No resource with given identifier|navigated away/.test(err.message) || Date.now() > end) throw err
    }
  }
}

/**
 * Runs `action` and waits for the page's GET responses matching each `parts` test ({name: (url) => boolean}).
 * Returns {name: {url, body, refetch({replace, params})}}.
 */
export async function capturePageApi(s, parts, action, { timeout = 60000 } = {}) {
  const waits = Object.entries(parts).map(([name, test]) => nextJson(s.page, test, timeout).then((got) => [name, ...got]))
  await action()
  const out = {}
  for (const [name, res, body, authorization] of await Promise.all(waits)) out[name] = answer(s, res.url(), body, authorization)
  return out
}

function answer(s, url, body, authorization) {
  return {
    url,
    body,
    async refetch(change) {
      const r = await s.context.request.get(withParams(url, change), { headers: authorization ? { authorization } : {} })
      if (!r.ok()) throw new Error(`${new URL(withParams(url, change)).pathname} answered ${r.status()}`)
      return r.json()
    }
  }
}

/**
 * The last GET answer matching `test` that `action` (or the page right after it) asks for, as {url, body, refetch}; null when none came
 * within `timeout`. Waits for every such answer, so read the screen after this returns: these pages paint a cached list first and ask the
 * API again in the background (OBSERVED: /payment-mode answered 5.6 s after the table showed), and a city switch asks again.
 */
export async function captureLastApi(s, test, action, { timeout = 15000 } = {}) {
  const asked = []
  const keep = (r) => { if (r.method() === 'GET' && test(r.url())) asked.push(r) }
  s.page.on('request', keep)
  try {
    await action()
    if (!asked.length) await s.page.waitForRequest((r) => r.method() === 'GET' && test(r.url()), { timeout }).catch(() => {})
    let last = null
    for (let i = 0; i < asked.length; i++) { // the list grows while answers come in
      const res = await asked[i].response()
      const body = res ? await res.json().catch(() => undefined) : undefined
      if (body !== undefined) last = [res.url(), body, (await asked[i].allHeaders()).authorization]
    }
    return last ? answer(s, ...last) : null
  } finally {
    s.page.off('request', keep)
  }
}

/** The visible table rows on the page as trimmed cell texts (rows with at least `minCells` cells), once a row has rendered. */
export async function readTableRows(s, { minCells = 2, timeout = 30000 } = {}) {
  await s.page.waitForSelector('tbody tr td >> visible=true', { timeout })
  await s.page.waitForTimeout(1000)
  return s.page.evaluate((min) => [...document.querySelectorAll('tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)')]
    .filter((r) => r.offsetParent).map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())).filter((c) => c.length >= min), minCells)
}

const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 0.01
const loose = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Problems between the rows a page shows (parsed) and the API rows it loaded for them, compared in order. `fields` maps a field name to
 * [screen value, API value]; a number compares within 0.01, text ignoring case, spaces and punctuation. Fields named mobile or email are
 * compared, never printed.
 */
export function judgeRowsAgainstApi(rows, apiRows, fields, what) {
  const problems = []
  if (rows.length !== apiRows.length) problems.push(`${what}: the table shows ${rows.length} row(s), the API answer the page loaded has ${apiRows.length}`)
  rows.slice(0, apiRows.length).forEach((r, i) => {
    for (const [name, [mine, theirs]] of Object.entries(fields)) {
      const a = mine(r)
      const b = theirs(apiRows[i])
      if (typeof a === 'number' ? near(a, Number(b)) : loose(a) === loose(b)) continue
      problems.push(/mobile|email/.test(name) ? `${what}: row ${i + 1} shows a different ${name} than the API` : `${what}: row ${i + 1} shows ${name} "${a}", the API gives "${b}"`)
    }
  })
  return problems
}

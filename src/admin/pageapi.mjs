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
  for (const [name, res, body, authorization] of await Promise.all(waits)) {
    out[name] = {
      url: res.url(),
      body,
      async refetch(change) {
        const r = await s.context.request.get(withParams(res.url(), change), { headers: authorization ? { authorization } : {} })
        if (!r.ok()) throw new Error(`${new URL(withParams(res.url(), change)).pathname} answered ${r.status()}`)
        return r.json()
      }
    }
  }
  return out
}

/** The visible table rows on the page as trimmed cell texts (rows with at least `minCells` cells), once a row has rendered. */
export async function readTableRows(s, { minCells = 2, timeout = 30000 } = {}) {
  await s.page.waitForSelector('tbody tr td >> visible=true', { timeout })
  await s.page.waitForTimeout(1000)
  return s.page.evaluate((min) => [...document.querySelectorAll('tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)')]
    .filter((r) => r.offsetParent).map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())).filter((c) => c.length >= min), minCells)
}

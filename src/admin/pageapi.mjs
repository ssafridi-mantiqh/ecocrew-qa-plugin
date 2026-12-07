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
 * Runs `action` and waits for the page's GET responses matching each `parts` test ({name: (url) => boolean}).
 * Returns {name: {url, body, refetch({replace, params})}}.
 */
export async function capturePageApi(s, parts, action, { timeout = 60000 } = {}) {
  const waits = Object.entries(parts).map(([name, test]) => s.page.waitForResponse((r) => r.request().method() === 'GET' && test(r.url()), { timeout }).then((res) => [name, res]))
  await action()
  const out = {}
  for (const [name, res] of await Promise.all(waits)) {
    const authorization = (await res.request().allHeaders()).authorization
    out[name] = {
      url: res.url(),
      body: await res.json(),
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

/**
 * Franchise isolation at the API: can an admin who belongs to one city read another city's data by sending that city's
 * warehouse ids? (A franchise admin's pages only ever send their own; the server must not trust what the client sends.)
 */

/** The same request with its warehouse id(s) replaced. */
export function swapWarehouses(url, ids) {
  return url.replace(/(warehouseIds?|warehouse_id)=[^&]*/, `$1=${ids}`)
}

/**
 * 'denied' (401/403), 'scoped' (the server answered with the admin's own data anyway), 'leak' (the admin got what the
 * unrestricted reference admin gets for the other city), 'inconclusive' (own and other look the same, nothing to tell),
 * or 'check' (matches neither).
 */
export function classifyProbe({ own, probe, reference }) {
  if (probe.st === 401 || probe.st === 403) return 'denied'
  const same = (a, b) => a.st === b.st && a.text === b.text
  if (same(reference, own)) return 'inconclusive'
  if (same(probe, own)) return 'scoped'
  if (same(probe, reference)) return 'leak'
  return 'check'
}

/** Loads the pages and returns the first scoped GET (one carrying warehouse ids) for each endpoint, keyed by endpoint. */
export async function captureScopedUrls(session, pages, endpoints) {
  const found = new Map()
  const listener = (req) => {
    if (req.method() !== 'GET') return
    const url = req.url()
    if (!/[?&](warehouseIds?|warehouse_id)=/.test(url)) return
    const path = url.split('?')[0]
    for (const ep of endpoints) if (path.includes(ep) && !found.has(ep)) found.set(ep, url)
  }
  session.page.on('request', listener)
  try {
    for (const p of pages) {
      try { await session.goto(p) } catch (err) { if (err.code !== 'AUTH') throw err }
      await session.page.waitForTimeout(9000)
    }
  } finally {
    session.page.off?.('request', listener)
  }
  return found
}

/** Endpoints where `sub` (a franchise admin) can read the other city's data. Throws when a result cannot be judged. */
export async function probeCrossCity({ sub, sup, own, other, endpoints = [...own.keys()] }) {
  const leaks = []
  const unclear = []
  for (const ep of endpoints) {
    if (!own.has(ep) || !other.has(ep)) throw new Error(`No scoped request for ${ep} was seen while the pages loaded, so it cannot be probed`)
    const ownRes = await sub.fetchText(own.get(ep))
    const probe = await sub.fetchText(other.get(ep))
    const reference = await sup.fetchText(other.get(ep))
    const verdict = classifyProbe({ own: ownRes, probe, reference })
    if (verdict === 'leak') leaks.push(ep)
    else if (verdict === 'inconclusive' || verdict === 'check') unclear.push(`${ep} (${verdict})`)
  }
  if (unclear.length && !leaks.length) throw new Error(`Cannot tell for: ${unclear.join(', ')}. Pick another city with different data`)
  return leaks
}

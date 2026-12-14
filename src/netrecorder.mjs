/**
 * Records the admin panel's API traffic for one persona. Only method, normalised path, status, duration and, for
 * error responses, a short redacted snippet are kept: never headers, cookies, tokens or request bodies.
 */
import { normalizeEndpoint, summarizeNetwork } from './network.mjs'
import { redact } from './state.mjs'

/**
 * Works out the API base from the URLs the admin calls: the busiest origin that is not the admin itself, plus the
 * first path segment when every call shares it (a stage prefix such as /sandbox). Needs at least two calls; else null.
 * This is a heuristic (HYPOTHESIS): the report says the base was detected, not configured.
 */
export function detectApiBase(urls, adminUrl) {
  let adminOrigin = null
  try { adminOrigin = new URL(adminUrl).origin } catch { /* no admin url */ }
  const byOrigin = new Map()
  for (const raw of urls) {
    try {
      const u = new URL(raw)
      if (u.origin === adminOrigin) continue
      byOrigin.set(u.origin, [...(byOrigin.get(u.origin) ?? []), u.pathname])
    } catch { /* not a url */ }
  }
  const [origin, paths] = [...byOrigin].sort((a, b) => b[1].length - a[1].length)[0] ?? []
  if (!origin || paths.length < 2) return null
  const first = paths.map((p) => p.split('/').filter(Boolean)[0])
  const shared = first.every((f) => f && f === first[0])
  const seconds = new Set(paths.map((p) => p.split('/').filter(Boolean)[1] ?? ''))
  return shared && seconds.size >= 2 ? `${origin}/${first[0]}` : origin
}

export function createNetRecorder({ persona, apiBase, adminUrl = '' }) {
  const configured = String(apiBase ?? '').replace(/\/$/, '')
  let step = 'startup' // traffic before the first step (sign-in, landing page) is reported as startup
  const raw = []
  const errors = []
  const seenUrls = []
  let adminOrigin = null
  try { adminOrigin = new URL(adminUrl).origin } catch { /* detection then treats every xhr as API */ }
  const detected = () => (configured ? null : detectApiBase(seenUrls, adminUrl))
  const baseNow = () => configured || detected() || ''
  const prefixOf = () => { try { return new URL(baseNow()).pathname.replace(/\/$/, '') } catch { return '/sandbox' } }
  const isXhr = (res) => { try { return ['xhr', 'fetch'].includes(res.request().resourceType?.()) } catch { return false } }
  const foreign = (url) => { try { return new URL(url).origin !== adminOrigin } catch { return false } }
  const isApi = (url, res) => (configured ? url.startsWith(configured) : res && isXhr(res) && foreign(url))

  return {
    setStep(id) { step = id },
    entries: () => raw.map((e) => { const { _raw, ...rest } = e; return _raw ? { ...rest, url: normalizeEndpoint(_raw, prefixOf()) } : rest }),
    detectedApiBase: () => detected(),
    consoleErrors: () => errors,
    attach(context, page) {
      context.on('response', async (res) => {
        const url = res.url()
        if (!isApi(url, res)) return
        if (!configured) seenUrls.push(url)
        const status = res.status()
        try { await res.finished() } catch { /* timing may be missing */ }
        const t = res.request().timing()
        const entry = { persona, step, method: res.request().method(), _raw: url, status, durationMs: Math.max(0, Math.round(t?.responseEnd ?? 0)) }
        if (status >= 400) {
          try { entry.bodySnippet = redact(String(await res.text())).slice(0, 300) } catch { /* body not available */ }
        }
        raw.push(entry)
      })
      context.on('requestfailed', (req) => {
        const url = req.url()
        if (!isApi(url, null)) {
          let hostPath = null
          try { const u = new URL(url); hostPath = u.host } catch { /* not a URL */ }
          if (hostPath) raw.push({ persona, step, method: req.method(), url: hostPath, status: null, durationMs: 0, failure: req.failure()?.errorText ?? 'failed', external: true })
          return
        }
        raw.push({ persona, step, method: req.method(), _raw: url, status: null, durationMs: 0, failure: req.failure()?.errorText ?? 'failed' })
      })
      page.on('console', (m) => { if (m.type() === 'error') errors.push({ persona, step, text: redact(m.text()) }) })
      page.on('pageerror', (e) => errors.push({ persona, step, text: redact(String(e?.message ?? e)) }))
    }
  }
}

/** One summary of all sessions' recorders (sessions without a recorder are skipped). */
export function collectNetwork(sessions, opts) {
  const withNet = Object.values(sessions).filter((s) => s.net)
  return summarizeNetwork(withNet.flatMap((s) => s.net.entries()), withNet.flatMap((s) => s.net.consoleErrors()), opts)
}

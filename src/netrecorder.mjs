/**
 * Records the admin panel's API traffic for one persona. Only method, normalised path, status, duration and, for
 * error responses, a short redacted snippet are kept: never headers, cookies, tokens or request bodies.
 */
import { normalizeEndpoint, summarizeNetwork } from './network.mjs'
import { redact } from './state.mjs'

export function createNetRecorder({ persona, apiBase }) {
  const base = String(apiBase ?? '').replace(/\/$/, '')
  let step = null
  const log = []
  const errors = []
  let prefix = '/sandbox'
  try { prefix = new URL(base).pathname.replace(/\/$/, '') } catch { /* keep default */ }
  const isApi = (url) => base !== '' && url.startsWith(base)

  return {
    setStep(id) { step = id },
    entries: () => log,
    consoleErrors: () => errors,
    attach(context, page) {
      context.on('response', async (res) => {
        const url = res.url()
        if (!isApi(url)) return
        const status = res.status()
        try { await res.finished() } catch { /* timing may be missing */ }
        const t = res.request().timing()
        const entry = { persona, step, method: res.request().method(), url: normalizeEndpoint(url, prefix), status, durationMs: Math.max(0, Math.round(t?.responseEnd ?? 0)) }
        if (status >= 400) {
          try { entry.bodySnippet = redact(String(await res.text())).slice(0, 300) } catch { /* body not available */ }
        }
        log.push(entry)
      })
      context.on('requestfailed', (req) => {
        const url = req.url()
        if (!isApi(url)) {
          let hostPath = null
          try { const u = new URL(url); hostPath = u.host } catch { /* not a URL */ }
          if (hostPath) log.push({ persona, step, method: req.method(), url: hostPath, status: null, durationMs: 0, failure: req.failure()?.errorText ?? 'failed', external: true })
          return
        }
        log.push({ persona, step, method: req.method(), url: normalizeEndpoint(url, prefix), status: null, durationMs: 0, failure: req.failure()?.errorText ?? 'failed' })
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

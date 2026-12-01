/** Pure analysis of recorded admin-panel traffic: which calls point at backend problems. */
import { redact } from './state.mjs'

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor((s.length - 1) / 2)]
}

/** "/orders/:id": the API's environment prefix, the query string and ids are removed, so nothing secret survives. */
export function normalizeEndpoint(url, prefix = '/sandbox') {
  let path
  try { path = new URL(url).pathname } catch { path = String(url).split('?')[0] }
  if (prefix && path.startsWith(`${prefix}/`)) path = path.slice(prefix.length)
  return path.replace(UUID, ':id').replace(/\/\d{3,}(?=\/|$)/g, '/:id') || '/'
}

/** 'server-error' | 'client-error' | 'failed' | 'slow' | 'expected' | 'ok' for one recorded call. */
export function classifyEntry(entry, { slowMs = 3000, expectedStatuses = {} } = {}) {
  if (entry.failure || entry.status == null) return 'failed'
  if (expectedStatuses[entry.status]) return 'expected'
  if (entry.status >= 500) return 'server-error'
  if (entry.status >= 400) return 'client-error'
  if (entry.durationMs > slowMs) return 'slow'
  return 'ok'
}

const SEVERITY = { 'server-error': 'error', failed: 'error', 'client-error': 'warn', slow: 'warn' }

/** Findings (problems and notes) and per-endpoint timing. `consoleErrors` are {persona, step, text}. */
export function summarizeNetwork(entries, consoleErrors = [], opts = {}) {
  const known = opts.knownSlow ?? []
  const findings = []
  const groups = new Map()
  for (const entry of entries) {
    const endpoint = normalizeEndpoint(entry.url)
    const kind = classifyEntry(entry, opts)
    const g = groups.get(endpoint) ?? { endpoint, durations: [], errors: 0 }
    g.durations.push(entry.durationMs)
    if (kind === 'server-error' || kind === 'client-error' || kind === 'failed') g.errors++
    groups.set(endpoint, g)
    if (kind === 'ok' || kind === 'expected') continue
    let severity = SEVERITY[kind]
    if (kind === 'slow' && known.some((k) => endpoint.includes(k))) severity = 'info'
    const what = entry.failure ? `request failed (${entry.failure})` : `${entry.method} ${entry.status} in ${entry.durationMs} ms`
    const snippet = entry.bodySnippet ? `: ${redact(String(entry.bodySnippet)).slice(0, 300)}` : ''
    findings.push({ severity, kind, endpoint, persona: entry.persona, step: entry.step, detail: `${what}${snippet}` })
  }
  for (const c of consoleErrors) {
    findings.push({ severity: 'warn', kind: 'console-error', endpoint: '', persona: c.persona, step: c.step, detail: redact(String(c.text)).slice(0, 300) })
  }
  const byEndpoint = [...groups.values()].map((g) => ({ endpoint: g.endpoint, calls: g.durations.length, p50Ms: median(g.durations), maxMs: Math.max(...g.durations), errors: g.errors }))
  return { findings, byEndpoint }
}

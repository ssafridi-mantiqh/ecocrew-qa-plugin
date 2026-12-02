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
export function classifyEntry(entry, { slowMs = 3000, expectedStatuses = {}, expected401 = [] } = {}) {
  if (entry.external && (entry.failure || entry.status == null)) return 'external-failure'
  if (/ERR_ABORTED/.test(entry.failure ?? '')) return 'aborted'
  if (entry.failure || entry.status == null) return 'failed'
  if (expectedStatuses[entry.status]) return 'expected'
  if (entry.status === 401 && expected401.some((x) => normalizeEndpoint(entry.url).endsWith(x))) return 'expected'
  if (entry.status >= 500) return 'server-error'
  if (entry.status >= 400) return 'client-error'
  if (entry.durationMs > slowMs) return 'slow'
  return 'ok'
}

const SEVERITY = { 'server-error': 'error', failed: 'error', 'client-error': 'warn', slow: 'warn', 'external-failure': 'warn', aborted: 'info' }

/** Findings (problems and notes) and per-endpoint timing. `consoleErrors` are {persona, step, text}. */
export function summarizeNetwork(entries, consoleErrors = [], opts = {}) {
  const known = opts.knownSlow ?? []
  const findings = []
  const raw = []
  const groups = new Map()
  for (const entry of entries) {
    const endpoint = entry.external ? entry.url : normalizeEndpoint(entry.url)
    const kind = classifyEntry(entry, opts)
    const g = groups.get(endpoint) ?? { endpoint, durations: [], errors: 0 }
    g.durations.push(entry.durationMs)
    if (kind === 'server-error' || kind === 'client-error' || kind === 'failed') g.errors++
    groups.set(endpoint, g)
    if (kind === 'ok' || kind === 'expected') continue
    let severity = SEVERITY[kind]
    if (kind === 'slow' && known.some((k) => endpoint.includes(k))) severity = 'info'
    const what = entry.failure ? `${entry.external ? `${entry.url} ` : ''}request failed (${entry.failure})` : `${entry.method} ${entry.status} in ${entry.durationMs} ms`
    const snippet = entry.bodySnippet ? `: ${redact(String(entry.bodySnippet)).slice(0, 300)}` : ''
    if (kind === 'external-failure' && (opts.knownExternal ?? []).includes(entry.url)) severity = 'info'
    raw.push({ severity, kind, endpoint, persona: entry.persona, step: entry.step, durationMs: entry.durationMs, detail: `${what}${snippet}` })
  }
  const grouped = new Map()
  for (const f of raw) {
    const key = `${f.kind}|${f.endpoint}|${f.severity}`
    const g = grouped.get(key) ?? []
    g.push(f)
    grouped.set(key, g)
  }
  for (const list of grouped.values()) {
    if (list.length === 1) { const { durationMs, ...one } = list[0]; findings.push({ ...one, count: 1 }); continue }
    const first = list[0]
    const times = list.map((x) => x.durationMs)
    const steps = [...new Set(list.map((x) => x.step))].join(', ')
    const detail = first.kind === 'slow'
      ? `${list.length} slow calls, median ${median(times)} ms, max ${Math.max(...times)} ms (steps: ${steps})`
      : `${list.length} times: ${first.detail} (steps: ${steps})`
    findings.push({ severity: first.severity, kind: first.kind, endpoint: first.endpoint, persona: first.persona, step: first.step, count: list.length, detail })
  }
  const consoleGroups = new Map()
  for (const c of consoleErrors) {
    const text = redact(String(c.text)).slice(0, 300)
    const g = consoleGroups.get(text) ?? { first: c, n: 0 }
    g.n++
    consoleGroups.set(text, g)
  }
  for (const [text, g] of consoleGroups) {
    findings.push({ severity: 'warn', kind: 'console-error', endpoint: '', persona: g.first.persona, step: g.first.step, count: g.n, detail: g.n > 1 ? `${g.n} times: ${text}` : text })
  }
  const byEndpoint = [...groups.values()].map((g) => ({ endpoint: g.endpoint, calls: g.durations.length, p50Ms: median(g.durations), maxMs: Math.max(...g.durations), errors: g.errors }))
  return { findings, byEndpoint }
}

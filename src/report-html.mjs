/**
 * The run report as one self-contained HTML page (report.html next to report.md), for testers to open in Chrome and share.
 * No scripts, no external files. Every value is scrubbed of secrets first, then HTML-escaped, so nothing in a step detail can
 * leak a password or inject markup.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { reportTitle, runOutcome, scrubText } from './report.mjs'
import { humanHelp } from './hints.mjs'
import { summarizeChainResults } from './chains/runall.mjs'

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c])

/** Status words to a badge: an icon plus the word, so the meaning never rests on colour alone. */
const BADGES = {
  pass: ['✓', 'pass'], passed: ['✓', 'pass'],
  fail: ['✗', 'fail'], failed: ['✗', 'fail'],
  skip: ['–', 'skip'], skipped: ['–', 'skip'],
  known: ['!', 'known'], 'needs-human': ['?', 'human']
}

const CSS = `
:root{color-scheme:light dark;--ok:#1a7f37;--bad:#cf222e;--warn:#9a6700;--muted:#6e7781;--line:#d0d7de;--bg:#fff;--fg:#1f2328}
@media (prefers-color-scheme:dark){:root{--ok:#3fb950;--bad:#f85149;--warn:#d29922;--muted:#8b949e;--line:#30363d;--bg:#0d1117;--fg:#e6edf3}}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:72rem;margin:0 auto;padding:1.5rem}h1{font-size:1.5rem;margin:0 0 1rem}h2{font-size:1.15rem;margin:2rem 0 .5rem}
dl{display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem;margin:0}dt{color:var(--muted)}dd{margin:0}
.wrap{container-type:inline-size;overflow-x:auto}table{border-collapse:collapse;width:100%}
caption{text-align:left;color:var(--muted);padding:.25rem 0}th,td{border-bottom:1px solid var(--line);padding:.4rem .5rem;text-align:left;vertical-align:top}
th{font-weight:600}td{overflow-wrap:anywhere}
@container (max-width:40rem){table,thead,tbody,tr,th,td{display:block}thead{position:absolute;left:-9999px}tr{border-bottom:1px solid var(--line);padding:.5rem 0}td{border:0;padding:.15rem 0}td::before{content:attr(data-label) ": ";color:var(--muted);font-weight:600}}
.badge{display:inline-block;padding:0 .45rem;border:1px solid currentColor;border-radius:1rem;font-size:.85em;white-space:nowrap}
.pass{color:var(--ok)}.fail{color:var(--bad)}.skip{color:var(--muted)}.known,.human{color:var(--warn)}
.verdict{font-size:1.25rem}`

/** Renders the run as an HTML document. `secrets` are exact values that must never appear. */
export function renderHtmlReport(state, { secrets = [] } = {}) {
  const t = (v) => escapeHtml(scrubText(String(v ?? ''), secrets))
  const badge = (status) => {
    const [icon, cls] = BADGES[String(status).split(' ')[0]] ?? ['•', 'skip']
    return `<span class="badge ${cls}"><span aria-hidden="true">${icon}</span> ${t(status)}</span>`
  }
  const table = (caption, headers, rows) => `<div class="wrap"><table><caption>${t(caption)}</caption><thead><tr>${headers.map((h) => `<th scope="col">${t(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td data-label="${t(headers[i])}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
  const list = (items) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`
  const title = reportTitle(state)
  const out = []
  const verdict = state.setupError || state.steps.some((s) => s.status === 'fail') ? 'fail' : state.progress ? 'skip' : runOutcome(state).exitCode === 0 ? 'pass' : 'known'
  out.push(`<h1>QA run report</h1><p class="verdict">${badge(verdict === 'pass' ? 'passed' : verdict === 'fail' ? 'failed' : verdict)} ${t(title)}</p>`)
  const meta = [['Run', state.runId], ['Date', state.startedAt], ['City', state.config?.city?.name], ['Profile', state.profile]].filter(([, v]) => v)
  out.push(`<dl>${meta.map(([k, v]) => `<dt>${t(k)}</dt><dd>${t(v)}</dd>`).join('')}</dl>`)
  if (state.chainsRun?.length) {
    const rows = summarizeChainResults(state.steps, state.chainsRun, state.skippedChains ?? []).map((r) => [t(r.chain), badge(r.result), t(r.steps)])
    out.push(`<h2>Chain summary</h2>${table('One row per check that ran or was skipped', ['Chain', 'Result', 'Steps'], rows)}`)
  }
  if (state.gates?.length) out.push(`<h2>Needs a human</h2>${list(state.gates.map((g) => `<strong>${t(g.kind)}</strong>: ${t(g.reason)}. To continue: ${t(g.resume)}.`))}`)
  out.push(`<h2>Steps</h2>${table(`${state.steps.length} step${state.steps.length === 1 ? '' : 's'}, in the order they ran`, ['#', 'Step', 'Result', 'Label', 'Detail'], state.steps.map((s, i) => [t(i + 1), t(s.title), badge(s.status), t(s.label), t(s.detail)]))}`)
  const failed = state.steps.find((s) => s.status === 'fail')
  if (failed) out.push(`<h2>What to do next</h2>${list(humanHelp(failed.id, state.runId).map(t))}`)
  if (state.leftovers?.length) out.push(`<h2>Left behind</h2>${list(state.leftovers.map((l) => `${t(l.chain)} (${t(l.step)}): ${t(l.how)}`))}`)
  out.push('<h2>Differences between admin views</h2>', state.differences?.length ? list(state.differences.flatMap((d) => d.messages.map((m) => `${t(d.step)}: ${t(m)}`))) : '<p>None</p>')
  if (state.network) {
    const shown = state.network.findings.filter((f) => f.severity !== 'info')
    out.push('<h2>Backend and network findings</h2>', shown.length ? table('Errors and warnings seen in the admin traffic', ['Severity', 'Kind', 'Endpoint', 'Detail'], shown.map((f) => [t(f.severity), t(f.kind), t(f.endpoint), t(f.detail)])) : '<p>No backend problems seen</p>')
  }
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t(`QA run ${state.runId}: ${title}`)}</title><style>${CSS}</style></head>
<body><main>${out.join('\n')}</main></body></html>
`
}

/** Writes report.html into `dir` and returns its path. */
export function writeHtmlReport(state, dir, opts = {}) {
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'report.html')
  writeFileSync(path, renderHtmlReport(state, opts))
  return path
}

/** Markdown report of one run. Everything passes through redaction before it is written. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { redact } from './state.mjs'

const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim()

function scrubText(text, secrets) {
  let out = redact(text)
  for (const s of secrets.filter((x) => x && x.length >= 4)) out = out.split(s).join('[redacted]')
  return out
}

/** Renders the run as Markdown. `secrets` are exact values that must never appear. */
export function renderReport(state, { secrets = [] } = {}) {
  const failed = state.steps.find((s) => s.status === 'fail')
  const lines = []
  lines.push(`# QA run report: ${failed ? `FAILED at ${failed.id}` : 'PASSED'}`)
  lines.push('')
  const personas = ['super admin']
  if (state.config.personas?.subAdmin) personas.push(`sub-admin (${state.config.personas.subAdmin.role})`)
  lines.push(`- Run: ${state.runId}`)
  lines.push(`- Date: ${state.startedAt}`)
  lines.push(`- City: ${state.config.city?.name ?? ''}`)
  lines.push(`- Admin views compared: ${personas.join(' and ')}`)
  lines.push(`- Edge cases: ${state.config.run?.edgeCases ? 'on' : 'off'}`)
  lines.push('')
  lines.push('## Steps')
  lines.push('')
  lines.push('| # | Step | Result | Label | Detail | Evidence |')
  lines.push('|---|------|--------|-------|--------|----------|')
  state.steps.forEach((s, i) => {
    lines.push(`| ${i + 1} | ${cell(s.title)} | ${s.status} | ${s.label} | ${cell(s.detail)} | ${cell((s.evidence ?? []).join(', '))} |`)
  })
  lines.push('')
  lines.push('## Differences between admin views')
  lines.push('')
  if (!state.differences?.length) lines.push('None')
  else for (const d of state.differences) for (const m of d.messages) lines.push(`- ${d.step}: ${m}`)
  lines.push('')
  lines.push('## Values read')
  lines.push('')
  const v = state.values ?? {}
  const show = [['Order id', 'orderId'], ['Slot id', 'slotId'], ['Pickup code', 'pickupCode'], ['Unload OTP', 'unloadOtp'], ['Stock before', 'stockBefore'], ['Stock after', 'stockAfter']]
  for (const [label, key] of show) if (v[key] !== undefined) lines.push(`- ${label}: ${typeof v[key] === 'object' ? JSON.stringify(v[key]) : v[key]}`)
  lines.push('')
  lines.push('## Observations')
  lines.push('')
  const notes = state.steps.filter((s) => s.label === 'OBSERVED' || s.label === 'HYPOTHESIS')
  if (!notes.length) lines.push('None')
  for (const s of notes) lines.push(`- [${s.label}] ${s.title}: ${s.detail}`)
  lines.push('')
  return scrubText(lines.join('\n'), secrets)
}

/** Writes report.md into `dir` and returns its path. */
export function writeReport(state, dir, opts = {}) {
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'report.md')
  writeFileSync(path, renderReport(state, opts))
  return path
}

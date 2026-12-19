/** Markdown report of one run. Everything passes through redaction before it is written. */
import { renderInventory } from './registry/inventory.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { redact } from './state.mjs'
import { maskPersonal } from './mask.mjs'
import { humanHelp } from './hints.mjs'
import { summarizeChainResults } from './chains/runall.mjs'

const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim()

/** Secrets out (exact values and token=...), then personal details masked (src/mask.mjs). */
export function scrubText(text, secrets = []) {
  let out = redact(text)
  for (const s of secrets.filter((x) => x && x.length >= 4)) out = out.split(s).join('[redacted]')
  return maskPersonal(out)
}

const RESUMED = /^Skipped \(resumed from/

/**
 * One verdict for the run: FAILED (a step failed), NOT COMPLETED (steps skipped for a reason other than resuming,
 * e.g. the tester declined), PASSED (all ran), or PASSED with a note when earlier steps were not re-run.
 */
export function runOutcome(state) {
  const waiting = state.steps.find((s) => s.status === 'needs-human')
  if (waiting && !state.steps.some((s) => s.status === 'fail')) return { title: `NEEDS HUMAN at ${waiting.id}`, exitCode: 3 }
  const failed = state.steps.find((s) => s.status === 'fail')
  if (failed) return { title: `FAILED at ${failed.id}`, exitCode: 1 }
  const skipped = state.steps.filter((s) => s.status === 'skip')
  const resumed = skipped.filter((s) => RESUMED.test(s.detail ?? ''))
  const notApplicable = skipped.filter((s) => /^(Not applicable|Skipped \(not applicable)/.test(s.detail ?? ''))
  if (skipped.length > resumed.length + notApplicable.length) return { title: 'NOT COMPLETED (steps did not run)', exitCode: 1 }
  const na = state.steps.find((x) => x.status === 'skip' && /^Not applicable/.test(x.detail ?? ''))
  if (na) return { title: `NOT APPLICABLE at ${na.id}: ${na.detail.replace(/^Not applicable: /, '')}`, exitCode: 0 }
  const known = state.steps.filter((s) => s.status === 'known').length
  if (known) return { title: `PASSED with ${known} known issue${known === 1 ? '' : 's'}`, exitCode: 0 }
  if (resumed.length) return { title: `PASSED (resumed: ${resumed.length} earlier step${resumed.length === 1 ? '' : 's'} not re-run)`, exitCode: 0 }
  return { title: 'PASSED', exitCode: 0 }
}

/** Last line of every report: whether a cheap model can stop here or should hand over to a stronger one. */
function strongerModelLine(state) {
  const reasons = []
  if (state.steps.some((s) => s.status === 'fail')) reasons.push('a step failed')
  if (state.network?.findings?.some((f) => f.severity === 'error')) reasons.push('the admin made a backend error call')
  if (state.differences?.length) reasons.push('admin views differ')
  return reasons.length ? `Needs a stronger model: yes, because ${reasons.join(' and ')}` : 'Needs a stronger model: no, the run was clean'
}

/** Renders the run as Markdown. `secrets` are exact values that must never appear. */
/** The headline: still running, stopped before it could start, or the final outcome. */
export function reportTitle(state) {
  if (state.setupError) return `FAILED at setup: ${state.setupError}`
  if (state.progress) return `IN PROGRESS (${state.progress}; this file is rewritten after every step)`
  return runOutcome(state).title
}

export function renderReport(state, { secrets = [] } = {}) {
  const lines = []
  lines.push(`# QA run report: ${reportTitle(state)}`)
  lines.push('')
  const personas = state.personasRun ? state.personasRun.map((p) => (p === 'superAdmin' ? 'super admin' : p)) : ['super admin']
  if (!state.personasRun && state.config.personas?.subAdmin) personas.push(`sub-admin (${state.config.personas.subAdmin.role})`)
  lines.push(`- Run: ${state.runId}`)
  lines.push(`- Date: ${state.startedAt}`)
  lines.push(`- City: ${state.config.city?.name ?? ''}`)
  lines.push(`- Admin views compared: ${personas.join(' and ')}`)
  if (state.apiBase) lines.push(`- API base: ${state.apiBase.value || '(unknown)'} (${state.apiBase.source}${state.apiBase.source === 'detected' ? ', detected from the admin traffic' : ''})`)
  if (state.profile) lines.push(`- Profile: ${state.profile}`)
  lines.push(`- Edge cases: ${state.config.run?.edgeCases ? 'on' : 'off'}`)
  lines.push('')
  if (state.chainsRun?.length) {
    lines.push('## Chain summary')
    lines.push('')
    const kindOf = new Map((state.chainMeta ?? []).map((m) => [m.id, m.kind]))
    lines.push('| Chain | Kind | Result | Steps |')
    lines.push('|---|---|---|---|')
    for (const r of summarizeChainResults(state.steps, state.chainsRun, state.skippedChains ?? [])) lines.push(`| ${r.chain} | ${kindOf.get(r.chain) ?? ''} | ${r.result}${r.result === 'skipped' ? ` (${state.skippedChains.find((x) => x.id === r.chain)?.reason})` : ''} | ${r.steps} |`)
    lines.push('')
  }
  if (state.inventory) lines.push(renderInventory(state.inventory))
  const inputs = Object.entries(state.inputs ?? {})
  if (inputs.length) {
    // the values this run tested with (state.inputs is already masked); repeat the run with them: --inputs <runId>
    lines.push('## Inputs')
    lines.push('')
    lines.push('| Input | Value | From |')
    lines.push('|---|---|---|')
    for (const [id, e] of inputs) lines.push(`| ${cell(id)} | ${cell(String(e.value ?? ''))} | ${cell(e.source ?? '')} |`)
    lines.push('')
    lines.push(`Run again with the same values: add \`--inputs ${state.runId}\`.`)
    lines.push('')
  }
  if (state.notes?.length) {
    lines.push('## Notes')
    lines.push('')
    for (const n of state.notes) lines.push(`- ${n}`)
    lines.push('')
  }
  if (state.gates?.length) {
    lines.push('## Needs a human')
    lines.push('')
    for (const g of state.gates) {
      lines.push(`- **${g.kind}**: ${g.reason}. If approved the tool will: ${g.willDo}.`)
      lines.push(`  To continue: ${g.resume}.`)
    }
    lines.push('')
  }
  lines.push('## Steps')
  lines.push('')
  lines.push('| # | Step | Result | Label | Detail | Evidence |')
  lines.push('|---|------|--------|-------|--------|----------|')
  state.steps.forEach((s, i) => {
    lines.push(`| ${i + 1} | ${cell(s.title)} | ${s.status} | ${s.label} | ${cell(s.detail)} | ${cell((s.evidence ?? []).join(', '))} |`)
  })
  lines.push('')
  const failedStep = state.steps.find((s) => s.status === 'fail')
  if (failedStep) {
    lines.push('## What to do next')
    lines.push('')
    for (const h of humanHelp(failedStep.id, state.runId)) lines.push(`- ${h}`)
    lines.push('')
  }
  const knownSteps = state.steps.filter((s) => s.status === 'known')
  if (knownSteps.length) {
    lines.push('## Known issues')
    lines.push('')
    lines.push('Work in progress on the product side: shown for information, not counted as failures.')
    for (const k of knownSteps) lines.push(`- ${cell(k.title)}: ${cell(k.detail)}`)
    lines.push('')
  }
  if (state.leftovers?.length) {
    lines.push('## Left behind')
    lines.push('')
    lines.push('These records remain and need a person, either because the product cannot remove them or because their cleanup could not finish (records are named QA-<run>-...):')
    for (const l of state.leftovers) lines.push(`- ${l.chain} (${l.step}): ${cell(l.how)}`)
    lines.push('')
  }
  lines.push('## Differences between admin views')
  lines.push('')
  if (!state.differences?.length) lines.push('None')
  else for (const d of state.differences) for (const m of d.messages) lines.push(`- ${d.step}: ${m}`)
  lines.push('')
  if (state.network) {
    const { findings, byEndpoint } = state.network
    const errors = findings.filter((f) => f.severity === 'error')
    const warns = findings.filter((f) => f.severity === 'warn')
    lines.push('## Backend and network findings')
    lines.push('')
    if (!errors.length && !warns.length) lines.push('No backend problems seen')
    else lines.push(`${errors.length} error${errors.length === 1 ? '' : 's'}, ${warns.length} warning${warns.length === 1 ? '' : 's'}`)
    for (const f of [...errors, ...warns, ...findings.filter((x) => x.severity === 'info')]) {
      lines.push(`- [${f.severity}] ${f.kind} ${f.endpoint} (${f.persona}, step ${f.step}): ${cell(f.detail)}`)
    }
    const slow = [...byEndpoint].sort((a, b) => b.maxMs - a.maxMs).slice(0, 5)
    if (slow.length) {
      lines.push('')
      lines.push('Slowest endpoints:')
      for (const r of slow) lines.push(`- ${r.endpoint}: ${r.calls} calls, median ${r.p50Ms} ms, max ${r.maxMs} ms, ${r.errors} failed`)
    }
    lines.push('')
  }
  lines.push('## Values read')
  lines.push('')
  const v = state.values ?? {}
  const show = [['Material', 'material'], ['Weight kg', 'weightKg'], ['Order id', 'orderId'], ['Slot id', 'slotId'], ['Pickup code', 'pickupCode'], ['Unload OTP', 'unloadOtp'], ['Stock before', 'stockBefore'], ['Stock after', 'stockAfter']]
  for (const [label, key] of show) if (v[key] !== undefined) lines.push(`- ${label}: ${typeof v[key] === 'object' ? JSON.stringify(v[key]) : v[key]}`)
  lines.push('')
  lines.push('## Observations')
  lines.push('')
  const notes = state.steps.filter((s) => s.label === 'OBSERVED' || s.label === 'HYPOTHESIS')
  if (!notes.length) lines.push('None')
  for (const s of notes) lines.push(`- [${s.label}] ${s.title}: ${s.detail}`)
  lines.push('')
  lines.push(strongerModelLine(state))
  return scrubText(lines.join('\n'), secrets)
}

/** Writes report.md into `dir` and returns its path. */
export function writeReport(state, dir, opts = {}) {
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'report.md')
  writeFileSync(path, renderReport(state, opts))
  return path
}

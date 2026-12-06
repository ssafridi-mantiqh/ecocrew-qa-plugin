/** Runs ordered steps: city checks before admin steps, one confirmation before data changes, stop on first failure. */
import { recordStep, redact } from './state.mjs'

const clean = (text, secrets) =>
  secrets.filter((s) => s && s.length >= 4).reduce((t, s) => t.split(s).join('[redacted]'), redact(String(text)))

const record = (ctx, result) => {
  recordStep(ctx.state, result)
  ctx.log?.(`${result.status.padEnd(4)} ${result.title}${result.detail ? ` — ${result.detail}` : ''}`)
  ctx.checkpoint?.()
}

/**
 * Makes one admin session show the configured city. If that fails the session may simply have expired
 * (the page turns into the sign-in page), so sign in again, reload the dashboard and try once more.
 */
async function prepareSession(session, city) {
  if (!city) return // no city configured: the Super Admin works across all cities
  try {
    await session.ensureCity(city)
  } catch {
    await session.ensureLoggedIn()
    await session.goto('/dashboard')
    await session.ensureCity(city)
  }
}

const skipped = (step, detail) => ({ id: step.id, title: step.title, status: 'skip', label: 'OBSERVED', detail, evidence: [], durationMs: 0 })

/**
 * The first step of `stepIds` that an earlier run did not finish. A step is finished when it passed, or when it was
 * skipped only because that run was itself a resume. Steps skipped after a failure or a declined confirmation are not.
 */
export function firstUnfinished(stepIds, previous) {
  const done = new Set(previous.filter((r) => r.status === 'pass' || (r.status === 'skip' && /^Skipped \(resumed from/.test(r.detail ?? ''))).map((r) => r.id))
  return stepIds.find((id) => !done.has(id))
}

/**
 * Step = {id, title, mutates, usesAdmin, run(ctx) → {label, detail, evidence?}}.
 * `ctx.confirm(message)` is asked once, right before the first step that changes data.
 */
export async function executeSteps(steps, ctx, { resumeFrom } = {}) {
  const secrets = ctx.secrets ?? []
  const start = resumeFrom ? steps.findIndex((s) => s.id === resumeFrom) : 0
  if (start === -1) throw new Error(`Cannot resume: no step named "${resumeFrom}"`)

  let confirmed = false
  let declined = false // nothing was changed, so there is nothing to clean up
  let stopped = null // detail to give every remaining step once the run has stopped

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    if (i < start) {
      record(ctx, skipped(step, `Skipped (resumed from ${resumeFrom})`))
      continue
    }
    if (stopped && (!step.always || declined)) {
      record(ctx, skipped(step, stopped))
      continue
    }
    if (step.mutates && !confirmed) {
      const changing = steps.slice(i).filter((s) => s.mutates).map((s) => s.title)
      confirmed = true
      if (!(await ctx.confirm(`This run will create or change sandbox data: ${changing.join('; ')}. Continue?`))) {
        stopped = 'Not confirmed by the tester'
        declined = true
        record(ctx, skipped(step, stopped))
        continue
      }
    }
    const started = Date.now()
    for (const s of Object.values(ctx.sessions ?? {})) s.net?.setStep(step.id)
    try {
      if (step.usesAdmin) {
        for (const session of Object.values(ctx.sessions)) await prepareSession(session, ctx.config.city.name)
      }
      const out = await step.run(ctx)
      record(ctx, {
        id: step.id,
        title: step.title,
        status: 'pass',
        label: out.label,
        detail: clean(out.detail ?? '', secrets),
        evidence: (out.evidence ?? []).map((e) => clean(e, secrets)),
        durationMs: Date.now() - started
      })
    } catch (err) {
      if (err?.code === 'NEEDS_HUMAN') {
        // a person must decide: not an error, and nothing past this point runs except cleanup
        ;(ctx.state.gates ??= []).push(err.gate)
        record(ctx, { id: step.id, title: step.title, status: 'needs-human', label: 'OBSERVED', detail: clean(err.message, secrets), evidence: [], durationMs: Date.now() - started })
        stopped = stopped ?? `Waiting for a person to decide at ${step.id}`
        continue
      }
      if (err?.code === 'NOT_APPLICABLE') {
        // the precondition for this check is not there (no order, no stock): skip with the reason, do not fail
        record(ctx, { id: step.id, title: step.title, status: 'skip', label: 'OBSERVED', detail: `Not applicable: ${clean(err.message, secrets)}`, evidence: [], durationMs: Date.now() - started })
        stopped = stopped ?? `Skipped (not applicable at ${step.id})`
        continue
      }
      const message = clean(err?.message ?? err, secrets)
      if (step.known) {
        // work in progress on the product side: say so, keep the run going, do not count it as a failure
        record(ctx, { id: step.id, title: step.title, status: 'known', label: 'OBSERVED', detail: `${message} (known: ${step.known})`, evidence: [], durationMs: Date.now() - started })
        continue
      }
      ctx.state.errors.push(`${step.id}: ${message}`)
      record(ctx, { id: step.id, title: step.title, status: 'fail', label: 'OBSERVED', detail: message, evidence: [], durationMs: Date.now() - started })
      stopped = stopped ?? `Skipped after ${step.id} failed`
    }
  }
  return ctx.state
}

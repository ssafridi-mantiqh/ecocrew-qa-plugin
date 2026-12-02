import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.mjs'
import { createRunState } from '../src/state.mjs'
import { executeSteps, firstUnfinished } from '../src/orchestrator.mjs'

const cfg = () => {
  const c = loadConfig(undefined, {})
  c.city.name = 'Kadapa'
  return c
}

/** Context with fake sessions that log ensureCity calls into a shared call log. */
function makeCtx({ confirmAnswer = true, secrets = [] } = {}) {
  const calls = []
  const sessions = {
    superAdmin: { ensureCity: async (c) => calls.push(`superAdmin.ensureCity(${c})`) },
    subAdmin: { ensureCity: async (c) => calls.push(`subAdmin.ensureCity(${c})`) }
  }
  const config = cfg()
  const ctx = {
    config,
    state: createRunState(config),
    sessions,
    maestro: null,
    exec: null,
    secrets,
    env: {},
    runDir: '/tmp/none',
    confirm: async (msg) => { calls.push(`confirm`); return confirmAnswer },
    log: () => {}
  }
  return { ctx, calls }
}

const step = (id, o = {}, calls) => ({
  id,
  title: `Step ${id}`,
  mutates: o.mutates ?? false,
  usesAdmin: o.usesAdmin ?? false,
  run: async () => {
    calls?.push(`run:${id}`)
    if (o.throws) throw new Error(o.throws)
    return { label: 'VERIFIED', detail: `${id} ok` }
  }
})
const ids = (state) => state.steps.map((s) => `${s.id}:${s.status}`)

test("executeSteps stops after the first failing step and marks the rest 'skip'", async () => {
  const { ctx, calls } = makeCtx()
  const steps = [step('a', {}, calls), step('b', { throws: 'boom' }, calls), step('c', {}, calls), step('d', {}, calls)]
  await executeSteps(steps, ctx)
  assert.deepEqual(ids(ctx.state), ['a:pass', 'b:fail', 'c:skip', 'd:skip'])
  assert.deepEqual(calls.filter((c) => c.startsWith('run:')), ['run:a', 'run:b'])
  assert.match(ctx.state.steps[1].detail, /boom/)
})

test('executeSteps calls ensureCity on every session before each usesAdmin step, in order', async () => {
  const { ctx, calls } = makeCtx()
  const steps = [step('a', { usesAdmin: true }, calls), step('b', {}, calls), step('c', { usesAdmin: true }, calls)]
  await executeSteps(steps, ctx)
  assert.deepEqual(calls, [
    'superAdmin.ensureCity(Kadapa)', 'subAdmin.ensureCity(Kadapa)', 'run:a',
    'run:b',
    'superAdmin.ensureCity(Kadapa)', 'subAdmin.ensureCity(Kadapa)', 'run:c'
  ])
})

test('confirm is called once, after read-only steps and before the first mutating step', async () => {
  const { ctx, calls } = makeCtx()
  const steps = [step('read', {}, calls), step('m1', { mutates: true }, calls), step('m2', { mutates: true }, calls)]
  await executeSteps(steps, ctx)
  assert.deepEqual(calls, ['run:read', 'confirm', 'run:m1', 'run:m2'])
})

test("a 'no' at the confirmation runs no mutating step and marks the rest skipped", async () => {
  const { ctx, calls } = makeCtx({ confirmAnswer: false })
  const steps = [step('m1', { mutates: true }, calls), step('m2', { mutates: true }, calls)]
  await executeSteps(steps, ctx)
  assert.deepEqual(calls, ['confirm'])
  assert.deepEqual(ids(ctx.state), ['m1:skip', 'm2:skip'])
  assert.match(ctx.state.steps[0].detail, /not confirmed/i)
})

test("a 'no' after earlier read-only steps keeps those results and skips from the first mutating step", async () => {
  const { ctx, calls } = makeCtx({ confirmAnswer: false })
  await executeSteps([step('read', {}, calls), step('m1', { mutates: true }, calls), step('after', {}, calls)], ctx)
  assert.deepEqual(ids(ctx.state), ['read:pass', 'm1:skip', 'after:skip'])
})

test('a run with no mutating step never asks for confirmation', async () => {
  const { ctx, calls } = makeCtx()
  await executeSteps([step('a', {}, calls), step('b', {}, calls)], ctx)
  assert.ok(!calls.includes('confirm'))
})

test('resumeFrom skips earlier steps and runs from the named one', async () => {
  const { ctx, calls } = makeCtx()
  await executeSteps([step('a', {}, calls), step('b', {}, calls), step('c', {}, calls)], ctx, { resumeFrom: 'b' })
  assert.deepEqual(ids(ctx.state), ['a:skip', 'b:pass', 'c:pass'])
  assert.deepEqual(calls, ['run:b', 'run:c'])
})

test('a step that throws is recorded as fail with the message, and secrets in the message are scrubbed', async () => {
  const { ctx } = makeCtx({ secrets: ['pw-secret-value'] })
  await executeSteps([step('a', { throws: 'login failed for pw-secret-value at https://x/?token=abc.def' })], ctx)
  const r = ctx.state.steps[0]
  assert.equal(r.status, 'fail')
  assert.ok(!r.detail.includes('pw-secret-value') && !r.detail.includes('abc.def'), r.detail)
  assert.ok(ctx.state.errors.length === 1 && !ctx.state.errors[0].includes('pw-secret-value'))
})

test('executeSteps records a duration for each step', async () => {
  const { ctx } = makeCtx()
  await executeSteps([step('a')], ctx)
  assert.equal(typeof ctx.state.steps[0].durationMs, 'number')
})

test('executeSteps logs one line per step as it finishes, with its result and detail', async () => {
  const { ctx } = makeCtx()
  const lines = []
  ctx.log = (l) => lines.push(l)
  await executeSteps([step('a'), step('b', { throws: 'boom' }), step('c')], ctx)
  assert.equal(lines.length, 3)
  assert.match(lines[0], /pass/i)
  assert.match(lines[0], /Step a/)
  assert.match(lines[1], /fail/i)
  assert.match(lines[1], /boom/)
  assert.match(lines[2], /skip/i)
})

const res = (id, status, detail = '') => ({ id, status, detail })
const IDS = ['doctor', 'preflight', 'place-order', 'admin-sees-placed', 'assign', 'report']

test('firstUnfinished returns the failed step of an earlier run', () => {
  const prev = [res('doctor', 'pass'), res('preflight', 'pass'), res('place-order', 'pass'), res('admin-sees-placed', 'fail'), res('assign', 'skip', 'Skipped after admin-sees-placed failed'), res('report', 'skip', 'Skipped after admin-sees-placed failed')]
  assert.equal(firstUnfinished(IDS, prev), 'admin-sees-placed')
})

test('firstUnfinished treats steps skipped by a previous resume as done, so a second resume never restarts', () => {
  const prev = [
    res('doctor', 'skip', 'Skipped (resumed from admin-sees-placed)'),
    res('preflight', 'skip', 'Skipped (resumed from admin-sees-placed)'),
    res('place-order', 'skip', 'Skipped (resumed from admin-sees-placed)'),
    res('admin-sees-placed', 'pass'),
    res('assign', 'fail'),
    res('report', 'skip', 'Skipped after assign failed')
  ]
  assert.equal(firstUnfinished(IDS, prev), 'assign')
})

test('firstUnfinished returns undefined when everything passed, and a step that was never recorded counts as unfinished', () => {
  assert.equal(firstUnfinished(IDS, IDS.map((id) => res(id, 'pass'))), undefined)
  assert.equal(firstUnfinished(IDS, [res('doctor', 'pass')]), 'preflight')
})

test('a step skipped because the tester declined the confirmation is unfinished', () => {
  const prev = [res('doctor', 'pass'), res('preflight', 'pass'), res('place-order', 'skip', 'Not confirmed by the tester')]
  assert.equal(firstUnfinished(IDS, prev), 'place-order')
})

/** A session whose first city check fails because the session expired; later ones succeed. */
function expiringSession(calls, { failTimes = 1 } = {}) {
  let fails = failTimes
  return {
    ensureCity: async (c) => { calls.push(`ensureCity(${c})`); if (fails-- > 0) throw new Error('locator.click: Timeout 30000ms exceeded') },
    ensureLoggedIn: async () => { calls.push('ensureLoggedIn') },
    goto: async (p) => { calls.push(`goto(${p})`) }
  }
}

test('before an admin step, a failing city check signs in again, reloads the dashboard and retries once', async () => {
  const { ctx, calls } = makeCtx()
  ctx.sessions = { superAdmin: expiringSession(calls) }
  await executeSteps([step('a', { usesAdmin: true }, calls)], ctx)
  assert.deepEqual(calls, ['ensureCity(Kadapa)', 'ensureLoggedIn', 'goto(/dashboard)', 'ensureCity(Kadapa)', 'run:a'])
  assert.deepEqual(ids(ctx.state), ['a:pass'])
})

test('if the city check still fails after signing in again, the step fails with that error and does not run', async () => {
  const { ctx, calls } = makeCtx()
  ctx.sessions = { superAdmin: expiringSession(calls, { failTimes: 2 }) }
  await executeSteps([step('a', { usesAdmin: true }, calls), step('b', {}, calls)], ctx)
  assert.deepEqual(ids(ctx.state), ['a:fail', 'b:skip'])
  assert.match(ctx.state.steps[0].detail, /Timeout/)
  assert.ok(!calls.includes('run:a'))
})

test('every step tags the network recorders of all sessions with its id before it runs', async () => {
  const { ctx } = makeCtx()
  const seen = []
  for (const [name, s] of Object.entries(ctx.sessions)) s.net = { setStep: (id) => seen.push(`${name}:${id}`) }
  await executeSteps([{ id: 'a', title: 'A', mutates: false, usesAdmin: false, run: async () => ({ label: 'VERIFIED' }) }], ctx)
  assert.deepEqual(seen, ['superAdmin:a', 'subAdmin:a'])
})

test('a step marked always still runs after an earlier step failed (cleanup), and the run is still reported as failed', async () => {
  const { ctx } = makeCtx()
  const ran = []
  const boom = { id: 'boom', title: 'Boom', mutates: false, usesAdmin: false, run: async () => { throw new Error('x') } }
  const skipMe = { id: 'skip', title: 'Skip', mutates: false, usesAdmin: false, run: async () => { ran.push('skip'); return { label: 'VERIFIED' } } }
  const cleanup = { id: 'cleanup', title: 'Cleanup', mutates: false, usesAdmin: false, always: true, run: async () => { ran.push('cleanup'); return { label: 'VERIFIED' } } }
  await executeSteps([boom, skipMe, cleanup], ctx)
  assert.deepEqual(ran, ['cleanup'])
  assert.deepEqual(ctx.state.steps.map((s) => s.status), ['fail', 'skip', 'pass'])
})

test('a failing step marked known is recorded as a known issue with the reason, and the run carries on', async () => {
  const { ctx } = makeCtx()
  const ran = []
  const known = { id: 'k', title: 'K', mutates: false, usesAdmin: false, known: 'dashboard is under development', run: async () => { throw new Error('totals identical') } }
  const next = { id: 'n', title: 'N', mutates: false, usesAdmin: false, run: async () => { ran.push('n'); return { label: 'VERIFIED' } } }
  await executeSteps([known, next], ctx)
  assert.deepEqual(ctx.state.steps.map((s) => s.status), ['known', 'pass'])
  assert.match(ctx.state.steps[0].detail, /totals identical.*known: dashboard is under development/)
  assert.deepEqual(ran, ['n'])
  assert.deepEqual(ctx.state.errors, [])
})

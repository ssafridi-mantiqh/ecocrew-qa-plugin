import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.mjs'
import { createRunState } from '../src/state.mjs'
import { chainToSteps, runChains } from '../src/chains/run.mjs'

function makeCtx({ confirmAnswer = true } = {}) {
  const config = loadConfig(undefined, {})
  config.city.name = 'Kadapa'
  const asked = []
  const sessions = { superAdmin: { ensureCity: async () => {} }, subAdmin: { ensureCity: async () => {} } }
  return {
    ctx: { config, state: createRunState(config), sessions, secrets: [], env: {}, runDir: '/tmp/none', log: () => {}, confirm: async (m) => (asked.push(m), confirmAnswer) },
    asked
  }
}
const chain = (o = {}) => ({
  id: 'c1', title: 'Chain one', connects: ['rate-card'], needs: { personas: ['superAdmin'], mutates: false },
  steps: [
    { admin: 'superAdmin', do: 'left', save: 'a' },
    { app: 'pickup', do: 'right', save: 'b' },
    { expect: 'same-items', left: 'a', right: 'b', explain: 'Rate card item missing from the Pickup App' }
  ],
  ...o
})
const vocab = (left, right, log = []) => ({
  left: async () => (log.push('left'), left),
  right: async () => (log.push('right'), right),
  boom: async () => { throw new Error('page did not load') },
  note: async () => (log.push('note'), 'ok')
})
const statuses = (ctx) => ctx.state.steps.map((s) => s.status)

test('values saved by one step are compared by a later expect step and the chain passes', async () => {
  const { ctx } = makeCtx()
  await runChains(ctx, [chain()], vocab(['Hard plastic', 'Steel'], ['steel', ' Hard plastic ']))
  assert.deepEqual(statuses(ctx), ['pass', 'pass', 'pass'])
})

test('same-items fails with the explain text and names the missing items on each side', async () => {
  const { ctx } = makeCtx()
  await runChains(ctx, [chain()], vocab(['Hard plastic', 'Newspapers'], ['Hard plastic', 'Tyres']))
  const failed = ctx.state.steps.find((s) => s.status === 'fail')
  assert.match(failed.detail, /Rate card item missing from the Pickup App/)
  assert.match(failed.detail, /only in left: Newspapers/)
  assert.match(failed.detail, /only in right: Tyres/)
})

test('same-items fails when both sides are empty, or when a side did not load', async () => {
  for (const [l, r] of [[[], []], [undefined, ['x']], [['x'], null]]) {
    const { ctx } = makeCtx()
    await runChains(ctx, [chain()], vocab(l, r))
    assert.equal(statuses(ctx).at(-1), 'fail', JSON.stringify([l, r]))
  }
})

test('equals compares numbers within an approx tolerance; subset-of and visible work on lists', async () => {
  const { ctx } = makeCtx()
  const c = chain({ steps: [
    { admin: 'superAdmin', do: 'left', save: 'a' },
    { admin: 'superAdmin', do: 'right', save: 'b' },
    { expect: 'equals', left: 'a', right: 'b', approx: 0.01, explain: 'values differ' }
  ] })
  await runChains(ctx, [c], vocab(40, 40.004))
  assert.equal(statuses(ctx).at(-1), 'pass')
  const { ctx: ctx2 } = makeCtx()
  await runChains(ctx2, [{ ...c, steps: [...c.steps.slice(0, 2), { expect: 'subset-of', left: 'a', right: 'b', explain: 'not a subset' }] }], vocab(['a'], ['a', 'b']))
  assert.equal(statuses(ctx2).at(-1), 'pass')
  const { ctx: ctx3 } = makeCtx()
  await runChains(ctx3, [{ ...c, steps: [...c.steps.slice(0, 2), { expect: 'visible', left: 'a', value: 'Roles', explain: 'Roles hidden' }] }], vocab(['Roles', 'Users'], 0))
  assert.equal(statuses(ctx3).at(-1), 'pass')
})

test('a step that throws fails the chain, later steps are skipped, cleanup steps still run', async () => {
  const { ctx } = makeCtx()
  const log = []
  const c = chain({
    needs: { personas: ['superAdmin'], mutates: true },
    steps: [{ admin: 'superAdmin', do: 'boom' }, { admin: 'superAdmin', do: 'note' }],
    cleanup: [{ admin: 'superAdmin', do: 'note' }]
  })
  await runChains(ctx, [c], vocab(1, 1, log))
  assert.deepEqual(statuses(ctx), ['fail', 'skip', 'pass'])
  assert.deepEqual(log, ['note'])
  assert.match(ctx.state.steps[0].detail, /page did not load/)
})

test('one failing chain does not stop the next chain, and the data-change question is asked once', async () => {
  const { ctx, asked } = makeCtx()
  const mut = (id, verb) => chain({ id, needs: { personas: ['superAdmin'], mutates: true }, steps: [{ admin: 'superAdmin', do: verb }], cleanup: [{ admin: 'superAdmin', do: 'note' }] })
  await runChains(ctx, [mut('first', 'boom'), mut('second', 'note')], vocab(1, 1))
  assert.equal(asked.length, 1)
  assert.deepEqual(ctx.state.steps.filter((s) => s.id.startsWith('second')).map((s) => s.status), ['pass', 'pass'])
})

test('a declined confirmation skips every data-changing chain', async () => {
  const { ctx } = makeCtx({ confirmAnswer: false })
  const c = chain({ needs: { personas: ['superAdmin'], mutates: true }, steps: [{ admin: 'superAdmin', do: 'note' }], cleanup: [{ admin: 'superAdmin', do: 'note' }] })
  await runChains(ctx, [c, { ...c, id: 'c2' }], vocab(1, 1))
  assert.ok(ctx.state.steps.every((s) => s.status === 'skip'))
})

test('a persona that is not configured fails the step with a plain message', async () => {
  const { ctx } = makeCtx()
  delete ctx.sessions.subAdmin
  await runChains(ctx, [chain({ steps: [{ admin: 'subAdmin', do: 'left' }] })], vocab([1], [1]))
  assert.match(ctx.state.steps[0].detail, /subAdmin.*not configured/)
})

test('chainToSteps gives each step a stable id and marks cleanup steps as always-run', () => {
  const steps = chainToSteps(chain({ needs: { personas: ['superAdmin'], mutates: true }, cleanup: [{ admin: 'superAdmin', do: 'note' }] }), vocab(1, 1))
  assert.deepEqual(steps.map((s) => s.id), ['c1:1', 'c1:2', 'c1:3', 'c1:cleanup-1'])
  assert.deepEqual(steps.map((s) => !!s.always), [false, false, false, true])
  assert.ok(steps.every((s) => s.mutates === true))
})

test('a verb marked hq runs without selecting the city (HQ pages have no city selector)', () => {
  const hq = Object.assign(async () => [], { hq: true })
  const steps = chainToSteps(chain({ steps: [{ admin: 'superAdmin', do: 'hqverb' }] }), { hqverb: hq })
  assert.equal(steps[0].usesAdmin, false)
  const normal = chainToSteps(chain({ steps: [{ admin: 'superAdmin', do: 'left' }] }), vocab([], []))
  assert.equal(normal[0].usesAdmin, true)
})

test('empty passes on an empty list and fails naming what was found; a list that did not load also fails', async () => {
  const c = (leak) => chain({ steps: [{ admin: 'superAdmin', do: 'left', save: 'a' }, { expect: 'empty', left: 'a', explain: 'Hidden pages still load' }] })
  const { ctx } = makeCtx()
  await runChains(ctx, [c()], vocab([], []))
  assert.equal(statuses(ctx).at(-1), 'pass')
  const { ctx: ctx2 } = makeCtx()
  await runChains(ctx2, [c()], vocab(['/admin-users'], []))
  assert.match(ctx2.state.steps.at(-1).detail, /Hidden pages still load.*\/admin-users/)
  const { ctx: ctx3 } = makeCtx()
  await runChains(ctx3, [c()], vocab(undefined, []))
  assert.equal(statuses(ctx3).at(-1), 'fail')
})

test('a step result summarises a large value instead of printing all of it', async () => {
  const { ctx } = makeCtx()
  const big = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`item-${i}`, i]))
  await runChains(ctx, [chain({ steps: [{ admin: 'superAdmin', do: 'left' }] })], vocab(big, []))
  assert.ok(ctx.state.steps[0].detail.length <= 220, ctx.state.steps[0].detail.length)
})

test('a chain with a known reason reports a failed expectation as a known issue, not a failure', async () => {
  const { ctx } = makeCtx()
  await runChains(ctx, [chain({ known: 'under development' })], vocab(['a'], ['b']))
  assert.equal(statuses(ctx).at(-1), 'known')
  assert.match(ctx.state.steps.at(-1).detail, /known: under development/)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.mjs'
import { createRunState } from '../src/state.mjs'
import { qaName } from '../src/chains/mutate.mjs'
import { runChains } from '../src/chains/run.mjs'
import { validateChain } from '../src/chains/load.mjs'
import { renderReport } from '../src/report.mjs'

function makeCtx() {
  const config = loadConfig(undefined, {})
  config.city.name = 'Kadapa'
  const sessions = { superAdmin: { ensureCity: async () => {} } }
  return { config, state: createRunState(config), sessions, secrets: [], env: {}, runDir: '/tmp/none', log: () => {}, confirm: async () => true }
}
const mut = (cleanup) => ({
  id: 'edit-role', kind: 'journey', title: 'Edit role', connects: ['roles'], needs: { personas: ['superAdmin'], mutates: true },
  steps: [{ admin: 'superAdmin', do: 'change' }],
  cleanup
})

test('qaName prefixes a record name with QA- and the run id so leftovers can be found and removed', () => {
  assert.equal(qaName('run-20261201181949-dfb651', 'Test role'), 'QA-dfb651-Test role')
})

test('qaName rejects an empty base name', () => {
  assert.throws(() => qaName('run-1-abc123', ''), /name/i)
})

test('every cleanup step must say how a person can undo it by hand', () => {
  const errors = validateChain(mut([{ admin: 'superAdmin', do: 'restore' }]), ['change', 'restore'])
  assert.ok(errors.some((e) => /cleanup step 1/.test(e) && /how/.test(e)))
  assert.deepEqual(validateChain(mut([{ admin: 'superAdmin', do: 'restore', how: 'Open Admin users, edit the role, restore the old modules' }]), ['change', 'restore']), [])
})

test('a failing cleanup is recorded as left behind with the manual steps, and the original failure stays first', async () => {
  const ctx = makeCtx()
  const vocab = { change: async () => { throw new Error('dialog did not open') }, restore: async () => { throw new Error('cannot restore') } }
  await runChains(ctx, [mut([{ admin: 'superAdmin', do: 'restore', how: 'Edit the role back by hand' }])], vocab)
  assert.equal(ctx.state.steps[0].status, 'fail')
  assert.match(ctx.state.steps[0].detail, /dialog did not open/)
  assert.equal(ctx.state.leftovers.length, 1)
  assert.deepEqual({ chain: ctx.state.leftovers[0].chain, how: ctx.state.leftovers[0].how }, { chain: 'edit-role', how: 'Edit the role back by hand' })
})

test('a successful cleanup leaves nothing behind', async () => {
  const ctx = makeCtx()
  await runChains(ctx, [mut([{ admin: 'superAdmin', do: 'restore', how: 'x' }])], { change: async () => 1, restore: async () => 1 })
  assert.deepEqual(ctx.state.leftovers ?? [], [])
})

test('the report lists what was left behind, with the manual steps; and says nothing when nothing was', () => {
  const ctx = makeCtx()
  ctx.state.steps.push({ id: 'edit-role:cleanup-1', title: 'x', status: 'pass', label: 'VERIFIED', detail: '', evidence: [], durationMs: 1 })
  assert.doesNotMatch(renderReport(ctx.state), /Left behind/)
  ctx.state.leftovers = [{ chain: 'edit-role', step: 'edit-role:cleanup-1', how: 'Edit the role back by hand' }]
  const text = renderReport(ctx.state)
  assert.match(text, /## Left behind/)
  assert.match(text, /Edit the role back by hand/)
})

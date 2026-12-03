import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../src/config.mjs'
import { createRunState } from '../src/state.mjs'
import { executeSteps } from '../src/orchestrator.mjs'
import { runOutcome, renderReport } from '../src/report.mjs'
import { NotApplicable, stockIsEmpty } from '../src/not-applicable.mjs'

const ctxFor = () => ({ config: loadConfig(undefined, {}), state: createRunState(loadConfig(undefined, {})), sessions: {}, secrets: [], confirm: async () => true, gates: null, log: () => {} })

test('a step that is not applicable is skipped with its reason; the rest of the chain is skipped, cleanup still runs, and the run does not fail', async () => {
  const ran = []
  const steps = [
    { id: 's1', title: 'read', run: async () => { throw new NotApplicable('No order found for the configured customer') } },
    { id: 's2', title: 'compare', run: async () => { ran.push('s2'); return { label: 'VERIFIED' } } },
    { id: 's3', title: 'cleanup', always: true, run: async () => { ran.push('s3'); return { label: 'VERIFIED' } } }
  ]
  const ctx = ctxFor()
  await executeSteps(steps, ctx)
  assert.deepEqual(ran, ['s3'])
  assert.equal(ctx.state.steps[0].status, 'skip')
  assert.match(ctx.state.steps[0].detail, /^Not applicable: No order found/)
  assert.equal(ctx.state.errors.length, 0, 'not applicable is not an error')
  const out = runOutcome(ctx.state)
  assert.match(out.title, /^NOT APPLICABLE at s1: No order found/)
  assert.equal(out.exitCode, 0)
  assert.match(renderReport(ctx.state), /NOT APPLICABLE/)
})

test('a failure still wins over not applicable, and a plain skip is still NOT COMPLETED', () => {
  const st = (steps) => ({ steps })
  assert.match(runOutcome(st([{ id: 'a', status: 'skip', detail: 'Not applicable: x' }, { id: 'b', status: 'fail', detail: '' }])).title, /FAILED at b/)
  assert.match(runOutcome(st([{ id: 'a', status: 'skip', detail: 'Not applicable: x' }, { id: 'b', status: 'skip', detail: 'Not confirmed by the tester' }])).title, /NOT COMPLETED/)
})

test('stockIsEmpty: a warehouse page that loaded but lists no stock is empty; a page that did not load is not', () => {
  assert.equal(stockIsEmpty({ text: 'Warehouse details Total stock summary ₹ 0 Category Quantity', rows: 0 }), true)
  assert.equal(stockIsEmpty({ text: 'Total stock summary ₹ 1,432', rows: 4 }), false)
  assert.equal(stockIsEmpty({ text: '', rows: 0 }), false, 'a blank page is a failure, not an empty warehouse')
})

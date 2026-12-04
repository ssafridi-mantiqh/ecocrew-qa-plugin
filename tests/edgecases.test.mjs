import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseEdgeCases, validateEdgeCases, withEdgeCases, edgeCaseSteps, textFlowYaml, buildEntry, appendEdgeCase, loadEdgeCases, suggestEdgeCases, formatSuggestions, formatEdgeCaseList, edgeCasesPath } from '../src/edgecases.mjs'
import { buildBugRows } from '../src/bug-report.mjs'
import { executeSteps } from '../src/orchestrator.mjs'
import { b2cSteps } from '../src/steps/b2c.mjs'
import { b2bSteps } from '../src/steps/b2b.mjs'
import { loadConfig } from '../src/config.mjs'

const stepIds = { b2c: b2cSteps.map((s) => s.id), b2b: b2bSteps.map((s) => s.id) }
const stage = { id: 'assigned-stage', flow: 'b2c', after: 'assign', title: 'Assigned', expect: 'Order is assigned', check: 'admin-stage-is', stage: 'assigned' }
const tmp = () => mkdtempSync(join(tmpdir(), 'edge-'))

test('the shipped example file is valid against the real step lists', () => {
  const cases = parseEdgeCases(readFileSync(new URL('../examples/ecocrew.edgecases.example.yaml', import.meta.url), 'utf8'), { stepIds })
  assert.ok(cases.length >= 5)
})

test('validation names every problem in plain words', () => {
  const errors = validateEdgeCases([{ id: 'Bad Id', flow: 'x', after: 'nope', check: 'magic' }, { ...stage, id: 'a', check: 'admin-amount-equals', value: 'abc' }, { ...stage, id: 'a', check: 'ui-text-visible', app: 'tv', text: 'x', stage: undefined }], { stepIds })
  const text = errors.join('\n')
  assert.match(text, /id must be lowercase/)
  assert.match(text, /flow must be b2c or b2b/)
  assert.match(text, /check must be one of/)
  assert.match(text, /value must be a number/)
  assert.match(text, /app must be user, pickup, warehouse/)
  assert.match(validateEdgeCases([{ ...stage, after: 'nope' }], { stepIds }).join(), /not a b2c step/)
  assert.match(validateEdgeCases([stage, stage]).join(), /used twice/)
  assert.match(validateEdgeCases([{ ...stage, stage: undefined }]).join(), /needs "stage"/)
  assert.match(validateEdgeCases([{ ...stage, extra: 1 }]).join(), /"extra" is not used/)
  assert.match(validateEdgeCases({}).join(), /must be a list/)
})

test('parse: empty file is no cases, bad YAML and bad cases throw one clear message', () => {
  assert.deepEqual(parseEdgeCases('# nothing yet\n'), [])
  assert.throws(() => parseEdgeCases('- id: [', { source: 'f.yaml' }), /f\.yaml is not valid YAML/)
  assert.throws(() => parseEdgeCases('- id: x\n', { source: 'f.yaml' }), /f\.yaml has problems:\n  - case 1 \(x\): flow must be/)
})

test('the file path comes from config edgeCases.file, relative to the base folder', () => {
  assert.equal(edgeCasesPath(loadConfig(), '/base'), '/base/ecocrew.edgecases.yaml')
  assert.equal(edgeCasesPath({ edgeCases: { file: 'mine.yaml' } }, '/base'), '/base/mine.yaml')
  assert.equal(edgeCasesPath({ edgeCases: { file: '/abs/m.yaml' } }, '/base'), '/abs/m.yaml')
})

test('withEdgeCases inserts each case right after the step it names and leaves the rest alone', () => {
  const dir = tmp()
  writeFileSync(join(dir, 'ecocrew.edgecases.yaml'), `- id: one\n  flow: b2c\n  after: assign\n  title: t\n  expect: e\n  check: note-only\n- id: two\n  flow: b2c\n  after: assign\n  title: t2\n  expect: e\n  check: note-only\n- id: other\n  flow: b2b\n  after: assign-b2b\n  title: t\n  expect: e\n  check: note-only\n`)
  const merged = withEdgeCases(b2cSteps, 'b2c', loadConfig(), { baseDir: dir })
  const ids = merged.map((s) => s.id)
  const i = ids.indexOf('assign')
  assert.deepEqual(ids.slice(i, i + 4), ['assign', 'edgecase:b2c:one', 'edgecase:b2c:two', 'rule-assigned-order'])
  assert.equal(merged.length, b2cSteps.length + 2)
  assert.equal(withEdgeCases(b2bSteps, 'b2b', loadConfig(), { baseDir: dir }).length, b2bSteps.length + 1)
  assert.ok(merged.filter((s) => s.id.startsWith('edgecase:')).every((s) => s.mutates === false))
})

test('withEdgeCases returns the same list when the file is missing, and throws when a case names an unknown step', () => {
  const dir = tmp()
  assert.equal(withEdgeCases(b2cSteps, 'b2c', loadConfig(), { baseDir: dir }), b2cSteps)
  writeFileSync(join(dir, 'ecocrew.edgecases.yaml'), `- id: x\n  flow: b2c\n  after: nowhere\n  title: t\n  expect: e\n  check: note-only\n`)
  assert.throws(() => withEdgeCases(b2cSteps, 'b2c', loadConfig(), { baseDir: dir }), /after "nowhere" is not a b2c step/)
})

const ctxFor = (extra = {}) => ({ config: { customer: { mobile: '1' }, city: { name: '' }, run: { slot: 'Evening' } }, state: { values: {}, steps: [], errors: [] }, sessions: {}, secrets: [], log: () => {}, ...extra })
const run = (c, ctx, readers) => edgeCaseSteps(c.flow, [c], readers)[0].run(ctx)

test('admin-stage-is passes on a match (alias or exact wording) and fails with the case id and the tester wording', async () => {
  const readers = { b2cStage: async () => 'Order assigned to pickup executive' }
  assert.equal((await run(stage, ctxFor(), readers)).label, 'VERIFIED')
  await assert.rejects(run({ ...stage, stage: 'closed' }, ctxFor(), readers), /Edge case assigned-stage failed\. Expected: Order is assigned \| Actual: the admin shows "Order assigned to pickup executive", not "closed"/)
  assert.equal((await run(stage, ctxFor(), { b2cStage: async () => null })).label, 'NOT TESTED')
})

test('b2b stage, amount and payment mode read the newest B2B order', async () => {
  const readers = { b2bOrder: async () => ({ stage: 'assigned', amountReceived: 245, paymentMode: 'UPI' }) }
  const b = { ...stage, flow: 'b2b', after: 'assign-b2b' }
  assert.equal((await run(b, ctxFor(), readers)).label, 'VERIFIED')
  assert.equal((await run({ ...b, check: 'admin-amount-equals', value: 245, stage: undefined }, ctxFor(), readers)).label, 'VERIFIED')
  await assert.rejects(run({ ...b, check: 'admin-amount-equals', value: 300, stage: undefined }, ctxFor(), readers), /amount received is 245, not 300/)
  assert.equal((await run({ ...b, check: 'admin-payment-mode-is', mode: 'upi', stage: undefined }, ctxFor(), readers)).label, 'VERIFIED')
  await assert.rejects(run({ ...b, check: 'admin-payment-mode-is', mode: 'Cash', stage: undefined }, ctxFor(), readers), /payment mode is "UPI", not "Cash"/)
})

test('b2c amount and payment mode need the order ids: without them the case is NOT TESTED, not failed', async () => {
  const c = { ...stage, check: 'admin-amount-equals', value: 10, stage: undefined }
  assert.equal((await run(c, ctxFor(), { b2cOrder: async () => null })).label, 'NOT TESTED')
  assert.equal((await run(c, ctxFor(), { b2cOrder: async () => ({ amountReceived: 10, paymentMode: 'Cash' }) })).label, 'VERIFIED')
})

test('note-only records the expectation as NOT TESTED', async () => {
  const r = await run({ ...stage, check: 'note-only', stage: undefined }, ctxFor())
  assert.equal(r.label, 'NOT TESTED')
  assert.match(r.detail, /Tester expects: Order is assigned/)
})

test('ui-text-visible writes a tiny read-only Maestro flow in the run folder and fails when the text is missing', async () => {
  const dir = tmp()
  const c = { ...stage, check: 'ui-text-visible', app: 'user', text: 'Track "Pickup"', stage: undefined }
  assert.equal(textFlowYaml('user', 'Track "Pickup"'), 'appId: com.ecocrew.app.sit\n---\n- assertVisible: "Track \\"Pickup\\""\n')
  let seen
  const ctx = ctxFor({ runDir: dir, maestro: { bin: 'maestro', device: 'd' } })
  const ok = await run(c, ctx, { runMaestro: async (o) => { seen = o; return { passed: true, debugDir: o.debugDir } } })
  assert.equal(ok.label, 'VERIFIED')
  assert.ok(existsSync(seen.flow))
  assert.doesNotMatch(readFileSync(seen.flow, 'utf8'), /launchApp|tapOn|clearState/)
  await assert.rejects(run(c, ctx, { runMaestro: async () => ({ passed: false, failedStep: 'Assert visible' }) }), /Edge case assigned-stage failed.*not visible in the user app/)
  assert.equal((await run(c, ctxFor(), {})).label, 'NOT TESTED')
})

test('an unmet case fails its step in the orchestrator and becomes a bug row in the tester wording', async () => {
  const [step] = edgeCaseSteps('b2c', [stage], { b2cStage: async () => 'Order placed' })
  const ctx = { ...ctxFor(), confirm: async () => true }
  await executeSteps([step], ctx)
  const failed = ctx.state.steps[0]
  assert.equal(failed.status, 'fail')
  assert.equal(failed.id, 'edgecase:b2c:assigned-stage')
  const [row] = buildBugRows({ state: { runId: 'run-1', config: { env: { adminUrl: 'https://x' } }, steps: ctx.state.steps, chainMeta: [] } })
  assert.equal(row.Title, 'Edge case: Assigned')
  assert.equal(row.Expected, 'Order is assigned')
  assert.match(row.Actual, /the admin shows "Order placed", not "assigned"/)
  assert.equal(row['Module / App'], 'Order flow (b2c)')
  assert.match(row['Steps to reproduce'], /edge case "assigned-stage"/)
})

test('buildEntry + appendEdgeCase write a valid, loadable entry and refuse duplicates', () => {
  const path = join(tmp(), 'ecocrew.edgecases.yaml')
  const entry = buildEntry({ id: 'amt', flow: 'b2c', after: 'pickup-collect', title: 'Amount', expect: 'it is 245', check: 'admin-amount-equals', value: '245' }, { stepIds })
  assert.equal(entry.value, 245)
  appendEdgeCase(path, entry, { stepIds })
  appendEdgeCase(path, buildEntry({ ...stage, id: 'two' }, { stepIds }), { stepIds })
  assert.deepEqual(loadEdgeCases(path, { stepIds }).map((c) => c.id), ['amt', 'two'])
  assert.throws(() => appendEdgeCase(path, entry, { stepIds }), /already in/)
  assert.throws(() => buildEntry({ ...stage, after: 'zzz' }, { stepIds }), /not a b2c step/)
  assert.deepEqual(loadEdgeCases(join(tmp(), 'missing.yaml')), [])
  assert.match(formatEdgeCaseList(loadEdgeCases(path)), /amt {2}\[b2c after pickup-collect\] {2}admin-amount-equals value=245/)
  assert.match(formatEdgeCaseList([]), /No edge cases yet/)
})

test('suggest proposes failed, observed and not-run steps of the order flow as note-only candidates', () => {
  const step = (id, status, label = 'VERIFIED', detail = '') => ({ id, title: `Title ${id}`, status, label, detail, evidence: [] })
  const state = { runId: 'run-9', config: { env: { adminUrl: 'u' } }, steps: [step('doctor', 'pass'), step('assign', 'fail', 'OBSERVED', 'boom'), step('rule-open-order', 'pass', 'OBSERVED', 'seen'), step('warehouse-unload', 'skip', 'OBSERVED', 'Skipped after assign failed'), step('role-crud:1', 'pass', 'OBSERVED')], chainMeta: [] }
  const found = suggestEdgeCases({ state, existing: [], stepIds })
  assert.deepEqual(found.map((s) => s.id), ['assign-recheck', 'rule-open-order-observed', 'warehouse-unload-not-run'])
  assert.ok(found.every((s) => s.check === 'note-only' && s.flow === 'b2c'))
  assert.equal(found[0].expect, 'Title assign passes.')
  assert.deepEqual(suggestEdgeCases({ state, existing: [{ id: 'assign-recheck' }], stepIds }).map((s) => s.id), ['rule-open-order-observed', 'warehouse-unload-not-run'])
  assert.match(formatSuggestions('run-9', found), /1\. assign-recheck {2}\[b2c after assign\].*--accept 1,3/s)
  assert.match(formatSuggestions('run-9', []), /nothing to suggest/)
  for (const s of found) { const { why, ...entry } = s; assert.doesNotThrow(() => buildEntry(entry, { stepIds })) }
})

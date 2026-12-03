import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGates, NeedsHuman, parseGateArgs, gateHelp } from '../src/human-gate.mjs'
import { executeSteps } from '../src/orchestrator.mjs'
import { createRunState } from '../src/state.mjs'
import { loadConfig } from '../src/config.mjs'
import { runOutcome, renderReport } from '../src/report.mjs'

const placeholder = { description: 'a generated 1x1 PNG (id-proof.png, 70 bytes)', create: () => '/tmp/generated.png' }

test('an upload without approval stops with NEEDS_HUMAN and says what would be uploaded', async () => {
  const gates = createGates({})
  await assert.rejects(() => gates.requireUpload({ id: 'c:2:upload', reason: 'ID proof for the new executive', placeholder }), (e) => {
    assert.ok(e instanceof NeedsHuman)
    assert.equal(e.code, 'NEEDS_HUMAN')
    assert.equal(e.gate.kind, 'upload')
    assert.match(e.gate.willDo, /generated 1x1 PNG/)
    assert.match(e.gate.resume, /--approve c:2:upload/)
    assert.match(e.gate.resume, /--file c:2:upload=/)
    return true
  })
})

test('--approve uses the generated placeholder; --file uses the human’s real file', async () => {
  assert.equal(await createGates({ approvals: ['c:2:upload'] }).requireUpload({ id: 'c:2:upload', reason: 'r', placeholder }), '/tmp/generated.png')
  assert.equal(await createGates({ files: { 'c:2:upload': '/home/me/id.png' } }).requireUpload({ id: 'c:2:upload', reason: 'r', placeholder }), '/home/me/id.png')
})

test('an approval is for one gate only', async () => {
  const gates = createGates({ approvals: ['a:1:upload'] })
  await assert.rejects(() => gates.requireUpload({ id: 'b:1:upload', reason: 'r', placeholder }), /NEEDS_HUMAN|human/i)
})

test('generic gates (destructive, credential, external-write, production) need an approval too', async () => {
  const gates = createGates({ approvals: ['x:destructive'] })
  assert.equal(await gates.require({ id: 'x:destructive', kind: 'destructive', reason: 'block executive', willDo: 'block QA-1' }), true)
  await assert.rejects(() => gates.require({ id: 'y:credential', kind: 'credential', reason: 'OTP', willDo: 'type the code' }), (e) => e.gate.kind === 'credential')
  assert.throws(() => createGates({}).require({ id: 'z', kind: 'bogus', reason: '', willDo: '' }), /unknown gate kind/i)
})

test('parseGateArgs reads repeated --approve and --file id=path; --yes approves nothing', () => {
  const a = parseGateArgs(['chains', 'run', '--yes', '--approve', 'a:1:upload', '--approve', 'b:2:destructive', '--file', 'c:3:upload=/x/y z.png'])
  assert.deepEqual(a.approvals, ['a:1:upload', 'b:2:destructive'])
  assert.deepEqual(a.files, { 'c:3:upload': '/x/y z.png' })
  assert.deepEqual(parseGateArgs(['--yes']), { approvals: [], files: {} })
  assert.throws(() => parseGateArgs(['--file', 'noequals']), /id=path/)
})

const fakeCtx = (gates) => ({ config: loadConfig(undefined, {}), state: createRunState(loadConfig(undefined, {})), sessions: {}, secrets: [], confirm: async () => true, gates, log: () => {} })

test('the orchestrator records a gate as needs-human, keeps cleanup running and reports NEEDS HUMAN with the resume command', async () => {
  const ran = []
  const steps = [
    { id: 's1', title: 'upload step', run: async () => { await createGates({}).requireUpload({ id: 's1:upload', reason: 'ID proof', placeholder }) } },
    { id: 's2', title: 'later step', run: async () => { ran.push('s2'); return { label: 'VERIFIED' } } },
    { id: 's3', title: 'cleanup', always: true, run: async () => { ran.push('s3'); return { label: 'VERIFIED' } } }
  ]
  const ctx = fakeCtx(null)
  await executeSteps(steps, ctx)
  assert.deepEqual(ran, ['s3'])
  assert.equal(ctx.state.steps[0].status, 'needs-human')
  assert.equal(ctx.state.errors.length, 0, 'a gate is not an error')
  assert.equal(ctx.state.gates.length, 1)
  const out = runOutcome(ctx.state)
  assert.match(out.title, /NEEDS HUMAN/)
  assert.equal(out.exitCode, 3)
  const md = renderReport(ctx.state)
  assert.match(md, /Needs a human/)
  assert.match(md, /--approve s1:upload/)
  assert.match(gateHelp(ctx.state.gates[0]).join('\n'), /ID proof/)
})

test('the input gate kind exists (a value only a person knows)', () => {
  assert.doesNotThrow(() => createGates({}).require({ id: 'i', kind: 'input', reason: 'which group', willDo: 'use it' }).catch(() => {}))
})

test('without a configured city (Super Admin sees all cities) admin steps do not try to select one', async () => {
  const cfg = loadConfig(undefined, {})
  cfg.city.name = ''
  const ctx = { config: cfg, state: createRunState(cfg), sessions: { superAdmin: { ensureCity: async () => { throw new Error('must not select a city') }, ensureLoggedIn: async () => {}, goto: async () => {} } }, secrets: [], confirm: async () => true, log: () => {} }
  await executeSteps([{ id: 'a', title: 'a', usesAdmin: true, run: async () => ({ label: 'VERIFIED' }) }], ctx)
  assert.equal(ctx.state.steps[0].status, 'pass')
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkValue, displayValue, INPUT_KINDS } from '../src/inputs/kinds.mjs'
import { validateInputs, mergeInputs, offlineDefault, describeDefault } from '../src/inputs/declare.mjs'
import { parseSetArgs, checkGiven, inputsRecord, saveInputs, loadInputs, prepareRunInputs, inputsLine } from '../src/inputs/store.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { resolveArgs } from '../src/chains/args.mjs'
import { checkRequirements } from '../src/needs.mjs'
import { loadConfig } from '../src/config.mjs'
import { renderReport } from '../src/report.mjs'
import { buildBugRows } from '../src/bug-report.mjs'

const CHAINS_DIR = fileURLToPath(new URL('../chains/', import.meta.url))
const step = (args) => ({ id: 's1', admin: 'superAdmin', do: 'x', args })
const chain = (inputs, args, extra = {}) => ({ id: 'c', title: 'c', connects: ['orders'], needs: { personas: ['superAdmin'] }, inputs, steps: [step(args)], ...extra })

test('kinds check what a tester types: dates are real, mobiles lose +91, weights are above 0, paths start with /', () => {
  assert.deepEqual(checkValue('date', '2026-12-20'), { value: '2026-12-20' })
  assert.match(checkValue('date', '2026-02-30').error, /not a real date/)
  assert.deepEqual(checkValue('mobile', '+91 98765 43210'), { value: '9876543210' })
  assert.match(checkValue('mobile', '12345').error, /10-digit/)
  assert.deepEqual(checkValue('weight', '2.5'), { value: 2.5 })
  assert.match(checkValue('weight', '0').error, /above 0/)
  assert.deepEqual(checkValue('paths', '/dashboard, /users'), { value: ['/dashboard', '/users'] })
  assert.match(checkValue('paths', 'dashboard').error, /starts with "\/"/)
  assert.match(checkValue('order-id', 'a b').error, /order id/)
  assert.match(checkValue('nope', 'x').error, /unknown input kind/)
})

test('a strict kind must be one of the live choices when they were read; a group may be typed freely', () => {
  const cities = [{ value: 'Pune', label: 'Pune' }, { value: 'Mysuru', label: 'Mysuru' }]
  assert.deepEqual(checkValue('city', 'pune', cities), { value: 'Pune' }, 'matched case-insensitively, the admin spelling kept')
  assert.match(checkValue('city', 'Goa', cities).error, /not one of the 2/)
  assert.deepEqual(checkValue('city', 'Goa', []), { value: 'Goa' }, 'no choices read: only the shape is checked')
  assert.deepEqual(checkValue('group', 'New Zone', [{ value: 'North', label: 'North' }]), { value: 'New Zone' })
})

test('mobiles show only their last 4 digits in reports and bug sheets', () => {
  assert.equal(displayValue('executive', '9876543210'), 'xxxxxx3210')
  assert.equal(displayValue('mobile', '9876543210'), 'xxxxxx3210')
  assert.equal(displayValue('city', 'Pune'), 'Pune')
  assert.equal(displayValue('paths', ['/a', '/b']), '/a, /b')
  assert.ok(INPUT_KINDS.executive.masked && INPUT_KINDS.mobile.masked)
})

test('validateInputs: every placeholder is declared, every declaration is used, and defaults fit their kind', () => {
  assert.deepEqual(validateInputs(chain([{ id: 'city', kind: 'city', question: 'Which city?', default: { from: 'city' } }], { c: '{{city}}' })), [])
  assert.deepEqual(validateInputs(chain([{ id: 'order', kind: 'order-id', question: 'Which order?', filter: { status: 'Ongoing' } }], { o: '{{input.order}}' })), [])
  const errs = (inputs, args) => validateInputs(chain(inputs, args)).join(' | ')
  assert.match(errs([], { c: '{{city}}' }), /\{\{city\}\} is not declared/)
  assert.match(errs([], { o: '{{order}}' }), /write \{\{input\.order\}\}/)
  assert.match(errs([{ id: 'w', kind: 'weight', question: 'kg?' }], { x: 1 }), /declared but no step uses/)
  assert.match(errs([{ id: 'w', kind: 'weight', question: 'kg?', default: -1 }], { w: '{{input.w}}' }), /above 0/)
  assert.match(errs([{ id: 'c', kind: 'group', question: 'g?', default: { from: 'city' } }], { c: '{{input.c}}' }), /gives a city, not a group/)
  assert.match(errs([{ id: 'p', kind: 'paths', question: 'p?', ask: false }], { p: '{{input.p}}' }), /ask: false needs a default/)
  assert.match(errs([{ id: 'c', kind: 'city', question: 'c?', filter: { status: 'Ongoing' } }], { c: '{{input.c}}' }), /does not apply to kind city/)
  assert.match(errs([{ id: 'o', kind: 'order-id', question: 'o?', filter: { status: 'Pending' } }], { o: '{{input.o}}' }), /must be one of Ongoing, Completed, Cancelled/)
  assert.match(errs([{ id: 'c', kind: 'city', question: 'c?', filter: { not: 'x' } }], { c: '{{input.c}}' }), /must name another input/)
  assert.match(errs([{ id: 'c', kind: 'city', question: 'c?', color: 'red' }], { c: '{{input.c}}' }), /unknown key "color"/)
  assert.match(errs([{ id: 'c', kind: 'blah', question: '' }], { c: '{{input.c}}' }), /unknown kind.*needs a question/)
})

test('mergeInputs: one question per id across chains, asked if any chain asks it; a kind clash names both chains', () => {
  const a = { id: 'a', inputs: [{ id: 'city', kind: 'city', question: 'Which city?' }, { id: 'p', kind: 'paths', question: 'p?', default: ['/'], ask: false }] }
  const b = { id: 'b', inputs: [{ id: 'city', kind: 'city', question: 'City?' }, { id: 'p', kind: 'paths', question: 'p?', default: ['/'] }] }
  const merged = mergeInputs([a, b])
  assert.deepEqual(merged.map((i) => [i.id, i.chains]), [['city', ['a', 'b']], ['p', ['a', 'b']]])
  assert.equal(merged[1].ask, undefined, 'b asks p, so the merged input is asked')
  assert.throws(() => mergeInputs([a, { id: 'z', inputs: [{ id: 'city', kind: 'group', question: 'g?' }] }]), /city" is a city in a but a group in z/)
})

test('the shipped chains: 18 declare inputs, the older short placeholders included, and all still load', () => {
  const chains = loadChains(CHAINS_DIR, VOCABULARY)
  const withInputs = chains.filter((c) => c.inputs?.length)
  assert.equal(withInputs.length, 18)
  const scoped = chains.find((c) => c.id === 'dashboard-scoped-by-city')
  assert.deepEqual(scoped.inputs.map((i) => [i.id, i.kind, i.filter?.not ?? null]), [['city', 'city', null], ['comparisonCity', 'city', 'city']])
  for (const c of chains.filter((x) => x.id.startsWith('group-slot-limit'))) assert.deepEqual(c.inputs.map((i) => [i.id, i.kind]), [['group', 'group']])
  for (const c of withInputs.filter((x) => x.id.startsWith('generic-'))) assert.ok(c.inputs.every((i) => i.ask === false), `${c.id}: the page list is not asked unless given`)
})

test('defaults are described in plain words and known before the run when config has them', () => {
  const city = { id: 'city', kind: 'city', question: 'c?', default: { from: 'city' } }
  assert.equal(offlineDefault(city, { city: { name: 'Pune' } }), 'Pune')
  assert.equal(offlineDefault(city, {}), null)
  assert.match(describeDefault(city), /city\.name in your config, else the city the admin header shows/)
  assert.equal(describeDefault({ id: 'w', kind: 'weight', question: 'w', default: 3 }), '3')
})

test('--set id=value is read from argv; a malformed one says how to write it', () => {
  assert.deepEqual(parseSetArgs(['test', 'dashboard', '--set', 'city=Pune', '--set', 'note=a=b', '--set', 'city=Mysuru']), { city: 'Mysuru', note: 'a=b' })
  assert.throws(() => parseSetArgs(['--set', 'city']), /--set needs id=value/)
})

test('checkGiven: values must be declared, fit their kind, and respect "must differ"', () => {
  const declared = [{ id: 'city', kind: 'city', question: 'c?' }, { id: 'comparisonCity', kind: 'city', question: 'o?', filter: { not: 'city' } }]
  assert.deepEqual(checkGiven(declared, { city: ' Pune ' }), { values: { city: 'Pune' }, errors: [] })
  assert.match(checkGiven(declared, { order: '1' }).errors[0], /none of these checks takes "order"/)
  assert.deepEqual(checkGiven(declared, { order: '1' }, { strictIds: false }).errors, [])
  assert.match(checkGiven(declared, { city: 'Pune', comparisonCity: 'pune' }).errors[0], /comparisonCity must differ from city/)
})

test('inputs.json: saved in the run folder with each value and its source, and read back by run id or path', () => {
  const runs = mkdtempSync(join(tmpdir(), 'ecocrew-inputs-'))
  const declared = [{ id: 'city', kind: 'city', question: 'c?' }, { id: 'executive', kind: 'executive', question: 'e?' }]
  const rec = inputsRecord({ runId: 'run-1-aa', chains: ['c'], given: { executive: '9876543210' }, used: { city: { kind: 'city', value: 'Pune', source: 'default (city)' }, executive: { kind: 'executive', value: 'xxxxxx3210', source: 'given for this run' } }, declared })
  assert.deepEqual(rec.inputs, { executive: { kind: 'executive', value: '9876543210', source: 'given for this run' }, city: { kind: 'city', value: 'Pune', source: 'default (city)' } }, 'a given value is saved whole, so a repeat run is exact')
  const path = saveInputs(join(runs, 'run-1-aa'), rec)
  assert.deepEqual(loadInputs('run-1-aa', runs), { executive: '9876543210', city: 'Pune' })
  assert.deepEqual(loadInputs(path, runs), { executive: '9876543210', city: 'Pune' })
  assert.throws(() => loadInputs('run-nope', runs), /No saved inputs.*ecocrew intake/)
  assert.equal(inputsLine(rec.inputs), 'executive=xxxxxx3210, city=Pune')
})

test('prepareRunInputs: --set wins over --inputs, a given city becomes the run city, and an unused intake run id is reused', () => {
  const runs = mkdtempSync(join(tmpdir(), 'ecocrew-inputs-'))
  const declared = [{ id: 'city', kind: 'city', question: 'c?', default: { from: 'city' } }, { id: 'group', kind: 'group', question: 'g?' }]
  saveInputs(join(runs, 'run-2-bb'), inputsRecord({ runId: 'run-2-bb', given: { city: 'Pune', group: 'North' }, declared }))
  const config = { city: { name: 'Home' } }
  const got = prepareRunInputs({ argv: ['test', 'x', '--inputs', 'run-2-bb', '--set', 'group=South'], declared, config, runsDir: runs })
  assert.deepEqual(got.values, { city: 'Pune', group: 'South' })
  assert.equal(got.config.city.name, 'Pune', 'every admin step switches to the given city')
  assert.equal(config.city.name, 'Home', 'the loaded config itself is not changed')
  assert.equal(got.runId, 'run-2-bb')
  writeFileSync(join(runs, 'run-2-bb', 'run_state.json'), '{}')
  assert.equal(prepareRunInputs({ argv: ['--inputs', 'run-2-bb'], declared, config, runsDir: runs }).runId, null, 'a folder that already holds a run is not reused')
  assert.match(prepareRunInputs({ argv: ['--set', 'zone=1'], declared, config, runsDir: runs }).errors[0], /none of these checks takes "zone"/)
  assert.match(prepareRunInputs({ argv: ['--inputs'], declared, config, runsDir: runs }).errors[0], /--inputs needs a run id/)
})

test('a given value fills {{input.x}} and the short names, and the run records what each placeholder took', async () => {
  const declared = [
    { id: 'city', kind: 'city', question: 'c?', default: { from: 'city' } },
    { id: 'order', kind: 'order-id', question: 'o?' },
    { id: 'kg', kind: 'weight', question: 'kg?', default: 4 },
    { id: 'executive', kind: 'executive', question: 'e?' }
  ]
  const state = {}
  const ctx = { config: { city: { name: 'Home' }, customer: {} }, sessions: {}, state, declared, inputs: { order: 'A1', executive: '9876543210' } }
  assert.deepEqual(await resolveArgs({ c: '{{city}}', o: '{{input.order}}', w: '{{ input.kg }}', e: '{{input.executive}}' }, ctx), { c: 'Home', o: 'A1', w: 4, e: '9876543210' })
  assert.deepEqual(state.inputsUsed, {
    city: { kind: 'city', value: 'Home', source: 'default (city)' },
    order: { kind: 'order-id', value: 'A1', source: 'given for this run' },
    kg: { kind: 'weight', value: 4, source: 'the chain default' },
    executive: { kind: 'executive', value: 'xxxxxx3210', source: 'given for this run' }
  }, 'run_state.json keeps a mobile masked')
  assert.equal((await resolveArgs({ c: '{{city}}' }, { ...ctx, inputs: { city: 'Pune' } })).c, 'Pune', 'a given city wins over config')
  await assert.rejects(() => resolveArgs({ o: '{{input.order}}' }, { ...ctx, inputs: {} }), (e) => e.code === 'NEEDS_HUMAN' && e.gate.kind === 'input' && /ecocrew intake.*--set order=/.test(e.gate.resume))
})

test('the comparison city avoids the city given for this run', async () => {
  const ctx = { config: { city: { name: 'Home' } }, sessions: {}, inputs: { city: 'Alpha' }, cityOptions: async () => ['Alpha', 'Home'] }
  assert.equal((await resolveArgs({ c: '{{comparisonCity}}' }, ctx)).c, 'Home')
})

test('requirement gate: a given group answers the customer.group question; an input with no default is asked', () => {
  const config = loadConfig(undefined, { ECOCREW_ADMIN_URL: 'https://x.sandbox.in', ECOCREW_SUPERADMIN_EMAIL: 'a@x.in' })
  const env = { ECOCREW_SUPERADMIN_PASSWORD: 'x' }
  const grp = chain([{ id: 'group', kind: 'group', question: 'Which group?', default: { from: 'group' } }], { g: '{{group}}' })
  assert.deepEqual(checkRequirements({ chains: [grp], config, env })[0].ask.map((a) => a.what), ['customer.group'])
  assert.deepEqual(checkRequirements({ chains: [grp], config, env, inputs: { group: 'North' } })[0].ask, [])
  const ord = chain([{ id: 'order', kind: 'order-id', question: 'Which order?' }], { o: '{{input.order}}' })
  const [r] = checkRequirements({ chains: [ord], config, env })
  assert.equal(r.status, 'ready', 'an ask never blocks: the run stops at the input gate if nobody answers')
  assert.match(r.ask[0].fix, /ecocrew intake --id c, or pass --set order=<value>/)
})

test('the report lists the inputs the run used; a bug names them, masked, with the --inputs to repeat it', () => {
  const state = {
    runId: 'run-3-cc', startedAt: '2026-12-17T00:00:00Z', config: { env: { adminUrl: 'https://admin.example.test' }, city: { name: 'Pune' }, run: {} },
    steps: [{ id: 'c:s1', title: 'Order opens', status: 'fail', label: 'bug', detail: 'Expected the order page. Found: a blank page', evidence: [] }],
    chainsRun: ['c'], chainMeta: [{ id: 'c', kind: 'journey', connects: ['orders'], inputs: ['order', 'executive'] }],
    inputs: { order: { kind: 'order-id', value: 'A1', source: 'given for this run' }, executive: { kind: 'executive', value: 'xxxxxx3210', source: 'given for this run' } }
  }
  const md = renderReport(state)
  assert.match(md, /## Inputs/)
  assert.match(md, /\| executive \| xxxxxx3210 \| given for this run \|/)
  assert.match(md, /--inputs run-3-cc/)
  const [row] = buildBugRows({ state })
  assert.match(row['Steps to reproduce'], /ecocrew chains run --id c --inputs run-3-cc \(step c:s1\)\. Inputs: order=A1, executive=xxxxxx3210\./)
  assert.doesNotMatch(JSON.stringify(row), /9876543210/)
})

test('a chain with no inputs keeps the old steps to reproduce and no Inputs section', () => {
  const state = { runId: 'r', startedAt: 'x', config: { env: { adminUrl: 'https://a.test' }, city: {}, run: {} }, steps: [{ id: 'c:s1', title: 'T', status: 'fail', label: 'bug', detail: 'd', evidence: [] }], chainMeta: [{ id: 'c', kind: 'journey', connects: ['orders'] }] }
  assert.doesNotMatch(renderReport(state), /## Inputs/)
  assert.equal(buildBugRows({ state })[0]['Steps to reproduce'], '1) Open https://a.test. 2) Run: ecocrew chains run --id c (step c:s1).')
})

test('saved inputs folders are git-ignored with the rest of runs/', () => {
  const ignore = readFileSync(fileURLToPath(new URL('../.gitignore', import.meta.url)), 'utf8')
  assert.match(ignore, /^runs\/?$/m)
  assert.ok(existsSync(CHAINS_DIR))
  mkdirSync(join(tmpdir(), 'unused'), { recursive: true })
})

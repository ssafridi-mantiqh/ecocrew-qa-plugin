import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { cityChoices, roleChoices, executiveChoices, orderChoices, groupChoices, applyNotFilter, readLiveChoices } from '../src/inputs/choices.mjs'
import { INPUT_KINDS } from '../src/inputs/kinds.mjs'
import { runIntake, questionsJson, checkAnswer, formatQuestion, hasDefault } from '../src/intake.mjs'
import { intakeCommand, pickForIntake } from '../src/intake-cli.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'

const API = 'https://api.example.test/sandbox'
const ORDERS = {
  Ongoing: { totalOrder: [{ id: 's1', label: 'Morning Slot' }, { id: 's2', label: 'Evening Slot' }] },
  s1: { order: [{ id: 'A1', status: 'Ongoing', areaGroup: { name: 'North' }, timeslot_id: { label: 'Morning Slot' }, created: '2026-12-15T10:00:00Z', userId: { name: 'Customer', mobile: '9000000001' } }] },
  s2: { order: [{ id: 'A2', status: 'Ongoing', areaGroup: { name: 'South' }, timeslot_id: { label: 'Evening Slot' }, created: '2026-12-16T10:00:00Z', userId: { name: 'Customer', mobile: '9000000002' } }] },
  Completed: { order: [{ id: 'C1', status: 'Completed', areaGroup: { name: 'North' }, created: '2026-12-01T10:00:00Z' }] },
  Cancelled: { order: [] }
}
const FIXTURES = [
  [/\/city\?/, { data: [{ city: 'Pune', state: 'Maharashtra' }, { city: 'Mysuru', state: 'Karnataka' }, { city: 'pune', state: '' }] }],
  [/\/admin-roles/, { data: [{ a_role: 'Franchise' }, { a_role: 'Admin' }] }],
  [/\/delivery-executive\?/, { result: [{ name: 'Ravi', phone: '9876543210', status: true }, { name: 'Off duty', phone: '9876500000', status: false }] }],
  [/slotId=s1/, ORDERS.s1],
  [/slotId=s2/, ORDERS.s2],
  [/status=Ongoing/, ORDERS.Ongoing],
  [/status=Completed/, ORDERS.Completed],
  [/status=Cancelled/, ORDERS.Cancelled]
]

/** A stand-in for an admin session: pages "load" their own API call, and refetches answer from saved bodies. Nothing real is opened. */
function fakeSession({ broken = [] } = {}) {
  const calls = { goto: [], get: [], city: [] }
  const pending = []
  const bodyFor = (url) => FIXTURES.find(([re]) => re.test(url))?.[1]
  const response = (url) => ({ url: () => url, request: () => ({ method: () => 'GET', allHeaders: async () => ({ authorization: 'Bearer test' }) }), json: async () => bodyFor(url) })
  const fire = (url) => { for (const p of [...pending]) if (p.pred(response(url))) { pending.splice(pending.indexOf(p), 1); p.resolve(response(url)) } }
  const PAGES = { '/master-directory/city': '/city?page=1&limit=10', '/master-directory/pickup-executives/list-pickup-executives': '/delivery-executive?page=1&limit=10' }
  return {
    calls,
    page: {
      waitForResponse: (pred) => new Promise((resolve, reject) => { pending.push({ pred, resolve }); setTimeout(() => reject(new Error('timed out')), 500) }),
      getByText: () => ({ first: () => ({ click: async () => fire(`${API}/admin-auth/admins?page=1&limit=10`) }) })
    },
    context: { request: { get: async (url) => { calls.get.push(url); const bad = broken.some((b) => url.includes(b)); return { ok: () => !bad, status: () => (bad ? 500 : 200), json: async () => bodyFor(url) } } } },
    async goto(path) {
      calls.goto.push(path)
      const status = /list-pickup-schedule\/(\w+)/.exec(path)?.[1]
      if (status) fire(`${API}/order?status=${status}&slotId=first&page=1&limit=10`)
      else if (PAGES[path]) fire(`${API}${PAGES[path]}`)
    },
    async ensureCity(city) { calls.city.push(city) }
  }
}

test('choice parsers: cities sorted with their state, roles, active executives masked, no customer details on orders', () => {
  assert.deepEqual(cityChoices(FIXTURES[0][1]), [{ value: 'Mysuru', label: 'Mysuru (Karnataka)' }, { value: 'Pune', label: 'Pune (Maharashtra)' }])
  assert.deepEqual(roleChoices(FIXTURES[1][1]).map((c) => c.value), ['Admin', 'Franchise'])
  assert.deepEqual(executiveChoices(FIXTURES[2][1]), [{ value: '9876543210', label: 'Ravi (mobile xxxxxx3210)' }])
  const orders = orderChoices([ORDERS.s1, ORDERS.s2, ORDERS.Completed])
  assert.deepEqual(orders.map((o) => o.value), ['A2', 'A1', 'C1'], 'newest first')
  assert.equal(orders[1].label, 'A1 (Ongoing, North, Morning Slot)')
  assert.doesNotMatch(JSON.stringify(orders), /9000000001|Customer/)
  assert.deepEqual(orderChoices([ORDERS.s1, ORDERS.Completed], { status: 'Completed' }).map((o) => o.value), ['C1'])
  assert.deepEqual(groupChoices([ORDERS.s1, ORDERS.s2, ORDERS.Completed]).map((g) => g.value), ['North', 'South'])
})

test('a "must differ" input does not offer the value the other input already holds', () => {
  const list = [{ value: 'Pune', label: 'Pune' }, { value: 'Mysuru', label: 'Mysuru' }]
  assert.deepEqual(applyNotFilter(list, { filter: { not: 'city' } }, { city: 'pune' }).map((c) => c.value), ['Mysuru'])
  assert.equal(applyNotFilter(list, { filter: { not: 'city' } }, {}).length, 2)
})

test('live choices come from the admin pages own API answers, each source read once, in the run city', async () => {
  const s = fakeSession()
  const inputs = [{ id: 'city', kind: 'city' }, { id: 'other', kind: 'city' }, { id: 'order', kind: 'order-id', filter: { status: 'Ongoing' } }, { id: 'exec', kind: 'executive' }, { id: 'role', kind: 'role' }, { id: 'kg', kind: 'weight' }]
  const { choices, failed } = await readLiveChoices(s, inputs, INPUT_KINDS, { city: 'Pune' })
  assert.deepEqual(failed, {})
  assert.deepEqual(choices.city.map((c) => c.value), ['Mysuru', 'Pune'])
  assert.equal(choices.other, choices.city, 'the same source is not read twice')
  assert.deepEqual(choices.order.map((c) => c.value), ['A2', 'A1'], 'every slot of the Ongoing list, one large page each')
  assert.deepEqual(choices.exec.map((c) => c.value), ['9876543210'])
  assert.deepEqual(choices.role.map((c) => c.value), ['Admin', 'Franchise'])
  assert.equal(choices.kg, undefined, 'a typed kind has no live choices')
  assert.ok(s.calls.get.every((u) => /limit=1000/.test(u)), 'one large page instead of ten rows')
  assert.ok(s.calls.city.includes('Pune'), 'orders and executives are read in the run city')
  assert.equal(s.calls.get.filter((u) => /\/city\?/.test(u)).length, 1)
})

test('a list that fails to load leaves that input to be typed; the others still get their choices', async () => {
  const { choices, failed } = await readLiveChoices(fakeSession({ broken: ['/city'] }), [{ id: 'city', kind: 'city' }, { id: 'role', kind: 'role' }], INPUT_KINDS)
  assert.match(failed.city, /answered 500/)
  assert.equal(choices.role.length, 2)
})

const cityInput = { id: 'city', kind: 'city', question: 'Which city should the dashboard checks use?', default: { from: 'city' } }
const otherInput = { id: 'comparisonCity', kind: 'city', question: 'Which other city should it compare with?', default: { from: 'comparisonCity' }, filter: { not: 'city' } }
const orderInput = { id: 'order', kind: 'order-id', question: 'Which ongoing order?', filter: { status: 'Ongoing' } }
const execInput = { id: 'executive', kind: 'executive', question: 'Which executive?' }
const cities = [{ value: 'Mysuru', label: 'Mysuru (Karnataka)' }, { value: 'Pune', label: 'Pune (Maharashtra)' }]

test('a question shows its numbered choices and what Enter keeps', () => {
  const text = formatQuestion(cityInput, { choices: cities, config: { city: { name: 'Pune' } } })
  assert.equal(text, 'Which city should the dashboard checks use?\n  1) Mysuru (Karnataka)\n  2) Pune (Maharashtra)\n  Enter keeps: Pune')
  assert.match(formatQuestion(orderInput, {}), /\(needed: no default\)/)
  assert.match(formatQuestion(cityInput, { failed: 'answered 500' }), /could not read the admin's list: answered 500; type the value/)
  assert.match(formatQuestion(cityInput, {}), /Enter keeps: city\.name in your config, else the city the admin header shows/)
})

test('an answer may be a choice number or a name; strict kinds must be listed; "must differ" is enforced', () => {
  assert.deepEqual(checkAnswer(cityInput, '2', { choices: cities }), { value: 'Pune' })
  assert.deepEqual(checkAnswer(cityInput, 'mysuru', { choices: cities }), { value: 'Mysuru' })
  assert.match(checkAnswer(cityInput, 'Goa', { choices: cities }).error, /not one of the 2/)
  assert.match(checkAnswer(otherInput, 'Pune', { choices: cities, answers: { city: 'Pune' } }).error, /pick a different one from city/)
  const orders = [{ value: '7', label: '7 (Ongoing)' }, { value: '42', label: '42 (Ongoing)' }]
  assert.deepEqual(checkAnswer(orderInput, '7', { choices: orders }), { value: '7' }, 'a number that is itself a listed order id is that order')
  assert.deepEqual(checkAnswer(orderInput, '2', { choices: orders }), { value: '42' })
  assert.deepEqual(checkAnswer(execInput, '1', { choices: [{ value: '9876543210', label: 'Ravi' }] }), { value: '9876543210' })
})

test('runIntake asks each question once, re-asks a wrong answer, keeps defaults on Enter, and skips given values', async () => {
  const typed = ['Goa', '2', '', '1']
  const shown = []
  const logs = []
  const { values, kept } = await runIntake({
    declared: [cityInput, otherInput, { id: 'paths', kind: 'paths', question: 'Pages?', default: ['/'], ask: false }, orderInput, execInput],
    given: { executive: '9876543210' },
    config: {},
    ask: async (text) => { shown.push(text); return typed.shift() },
    choicesFor: async (input, answers) => (input.kind === 'city' ? applyNotFilter(cities, input, answers) : input.kind === 'order-id' ? { choices: [{ value: 'A2', label: 'A2' }], failed: null } : []),
    log: (m) => logs.push(m)
  })
  assert.deepEqual(values, { executive: '9876543210', city: 'Pune', order: 'A2' })
  assert.deepEqual(kept, ['comparisonCity'], 'Enter on a question with a default keeps it for the run to resolve')
  assert.match(logs.join('\n'), /"Goa" is not one of the 2/)
  assert.equal(shown.length, 4)
  assert.equal(shown[1], '', 'a re-ask does not print the question again')
  assert.doesNotMatch(shown.join('\n'), /Pages\?/, 'ask: false is not asked')
  assert.doesNotMatch(shown[2], /Pune/, 'the comparison city does not offer the city just picked')
})

test('runIntake gives up after three wrong answers to one question and says how to pass the value', async () => {
  await assert.rejects(() => runIntake({ declared: [orderInput], ask: async () => '', choicesFor: async () => [] }), /No valid answer for "order" after 3 tries.*--set order=/)
})

test('questionsJson is what an agent reads: open questions, defaults, picks, and which are still needed; mobiles never raw', () => {
  const q = questionsJson({ declared: [cityInput, otherInput, orderInput, execInput], given: { city: 'Pune' }, config: { city: { name: 'Pune' } }, choices: { comparisonCity: cities, executive: [{ value: '9876543210', label: 'Ravi (mobile xxxxxx3210)' }] }, failed: { order: 'answered 500' } })
  assert.deepEqual(q.questions.map((x) => x.id), ['comparisonCity', 'order', 'executive'])
  assert.deepEqual(q.questions[0].choices, [{ pick: 1, value: 'Mysuru', label: 'Mysuru (Karnataka)' }], 'the city already given is not offered')
  assert.equal(q.questions[0].differentFrom, 'city')
  assert.equal(q.questions[1].choicesError, 'answered 500')
  assert.deepEqual(q.questions[2].choices, [{ pick: 1, label: 'Ravi (mobile xxxxxx3210)' }])
  assert.deepEqual(q.missing, ['order', 'executive'])
  assert.doesNotMatch(JSON.stringify(q), /9876543210/)
  assert.equal(hasDefault(otherInput, {}), true, 'a named default resolves at run time')
})

const CHAINS = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
const deps = (over = {}) => {
  const out = []
  const log = []
  return {
    printed: out, logged: log,
    chains: CHAINS,
    config: { city: { name: 'Pune' }, customer: {}, env: {} },
    runsDir: mkdtempSync(join(tmpdir(), 'ecocrew-intake-')),
    newRunId: () => 'run-20261217000000-abc123',
    isTTY: false,
    ask: async () => '',
    log: (m) => log.push(m),
    out: (m) => out.push(m),
    rerun: async () => 0,
    openSession: async () => ({ session: fakeSession(), close: async () => {} }),
    ...over
  }
}

test('intake picks checks like test does: a module, or --module / --tag / --id; anything else is a plain error', () => {
  assert.deepEqual(pickForIntake(CHAINS, ['intake', '--id', 'dashboard-scoped-by-city']).selection, ['chains', 'run', '--id', 'dashboard-scoped-by-city'])
  assert.equal(pickForIntake(CHAINS, ['intake', 'dashboard']).selection.join(' '), 'test dashboard')
  assert.throws(() => pickForIntake(CHAINS, ['intake']), /Say which checks/)
  assert.throws(() => pickForIntake(CHAINS, ['intake', 'nope']), /Unknown module "nope"/)
})

test('intake without a terminal prints the questions as JSON with live choices, and saves nothing yet', async () => {
  const d = deps()
  assert.equal(await intakeCommand(['intake', '--id', 'dashboard-scoped-by-city'], d), 0)
  const q = JSON.parse(d.printed[0])
  assert.deepEqual(q.questions.map((x) => [x.id, x.default]), [['city', 'Pune'], ['comparisonCity', 'city.comparisonName in your config, else the first other city in the city selector']])
  assert.deepEqual(q.questions[0].choices.map((c) => c.pick), [1, 2])
  assert.deepEqual(q.questions[1].choices.map((c) => c.value), ['Mysuru'], 'the configured city is not offered as the comparison city')
  assert.match(q.next, /--set <id>=<value or pick number>/)
  assert.equal(existsSync(join(d.runsDir, 'run-20261217000000-abc123')), false)
})

test('intake with --set (a name or a pick number) saves inputs.json and prints the run command', async () => {
  const d = deps()
  assert.equal(await intakeCommand(['intake', '--id', 'dashboard-scoped-by-city', '--set', 'city=2', '--set', 'comparisonCity=Mysuru'], d), 0)
  const saved = JSON.parse(readFileSync(join(d.runsDir, 'run-20261217000000-abc123', 'inputs.json'), 'utf8'))
  assert.deepEqual(saved.inputs, { city: { kind: 'city', value: 'Pune', source: 'given for this run' }, comparisonCity: { kind: 'city', value: 'Mysuru', source: 'given for this run' } })
  assert.deepEqual(saved.chains, ['dashboard-scoped-by-city'])
  assert.deepEqual(JSON.parse(d.printed[0]), { saved: join(d.runsDir, 'run-20261217000000-abc123', 'inputs.json'), runId: 'run-20261217000000-abc123', run: 'ecocrew chains run --id dashboard-scoped-by-city --inputs run-20261217000000-abc123' })
})

test('intake refuses a value the admin does not list, the same city twice, or an id no chosen check takes', async () => {
  const d = deps()
  assert.equal(await intakeCommand(['intake', '--id', 'dashboard-scoped-by-city', '--set', 'city=Goa'], d), 2)
  assert.match(d.logged.join('\n'), /city: "Goa" is not one of the 2/)
  const e = deps()
  assert.equal(await intakeCommand(['intake', '--id', 'dashboard-scoped-by-city', '--set', 'city=Pune', '--set', 'comparisonCity=Pune'], e), 2)
  assert.match(e.logged.join('\n'), /comparisonCity: "Pune" is not one of the 1|pick a different one/)
  const f = deps()
  assert.equal(await intakeCommand(['intake', '--id', 'dashboard-scoped-by-city', '--set', 'zone=1'], f), 2)
  assert.match(f.logged.join('\n'), /none of these checks takes "zone"/)
})

test('intake --defaults keeps every default; --no-live opens no admin session and lets values be typed', async () => {
  let opened = 0
  const d = deps({ openSession: async () => { opened++; return { session: fakeSession(), close: async () => {} } } })
  assert.equal(await intakeCommand(['intake', '--id', 'dashboard-scoped-by-city', '--defaults', '--no-live'], d), 0)
  assert.equal(opened, 0)
  const saved = JSON.parse(readFileSync(join(d.runsDir, 'run-20261217000000-abc123', 'inputs.json'), 'utf8'))
  assert.deepEqual(saved.inputs, {}, 'nothing given: every input keeps its default, resolved when the run starts')
  const g = deps()
  assert.equal(await intakeCommand(['intake', '--id', 'dashboard-scoped-by-city', '--no-live', '--set', 'city=Goa'], g), 0, 'with no list read, any city name is taken')
})

test('intake in a terminal asks one question at a time and --run starts the run with the saved inputs', async () => {
  const typed = ['1', '']
  let ran = null
  const d = deps({ isTTY: true, ask: async () => typed.shift(), rerun: async (argv) => { ran = argv; return 0 } })
  assert.equal(await intakeCommand(['intake', '--id', 'dashboard-scoped-by-city', '--run'], d), 0)
  assert.deepEqual(ran, ['chains', 'run', '--id', 'dashboard-scoped-by-city', '--inputs', 'run-20261217000000-abc123'])
  const saved = JSON.parse(readFileSync(join(d.runsDir, 'run-20261217000000-abc123', 'inputs.json'), 'utf8'))
  assert.deepEqual(Object.keys(saved.inputs), ['city'])
  assert.equal(saved.inputs.city.value, 'Mysuru')
})

test('the admin could not be opened: intake says so and the tester types the values', async () => {
  const d = deps({ openSession: async () => { throw new Error('ECOCREW_SUPERADMIN_PASSWORD is not set') } })
  assert.equal(await intakeCommand(['intake', '--id', 'dashboard-scoped-by-city'], d), 0)
  assert.match(d.logged[0], /Could not read the admin's lists \(ECOCREW_SUPERADMIN_PASSWORD is not set\): type the values instead/)
  assert.deepEqual(JSON.parse(d.printed[0]).questions[0].choices, [])
})

test('checks that take no inputs say so and point at the run command', async () => {
  const noInputs = CHAINS.find((c) => !c.inputs?.length)
  const d = deps()
  assert.equal(await intakeCommand(['intake', '--id', noInputs.id], d), 0)
  assert.match(d.logged[0], new RegExp(`take no inputs: run them with "ecocrew chains run --id ${noInputs.id}"`))
})

test('ecocrew intake works end to end without a terminal or an admin (--no-live), and help lists it', () => {
  const home = mkdtempSync(join(tmpdir(), 'ecocrew-home-'))
  const env = { ...process.env, ECOCREW_QA_HOME: home, ECOCREW_ADMIN_URL: '', ECOCREW_CITY: '' }
  const r = spawnSync(process.execPath, ['bin/ecocrew-qa.mjs', 'intake', '--id', 'group-slot-limit-shows-in-calendar', '--no-live', '--set', 'group=North Zone'], { encoding: 'utf8', env, input: '' })
  assert.equal(r.status, 0, r.stderr)
  const saved = JSON.parse(r.stdout.trim().split('\n').pop())
  assert.match(saved.run, /^ecocrew chains run --id group-slot-limit-shows-in-calendar --inputs run-\d{14}-[0-9a-f]{6}$/)
  assert.equal(JSON.parse(readFileSync(saved.saved, 'utf8')).inputs.group.value, 'North Zone')
  const help = spawnSync(process.execPath, ['bin/ecocrew-qa.mjs', 'intake', '--help'], { encoding: 'utf8', env })
  assert.match(help.stdout, /^intake: Ask the values the chosen checks need/)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { parseMaestroOutput, runMaestroFlow, readHierarchy } from '../src/maestro.mjs'

const fixture = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8')
const FLOW_DIR = new URL('../flows/maestro/', import.meta.url)

test('parseMaestroOutput on maestro-output-pass.txt: every step COMPLETED or SKIPPED, no failed step', () => {
  const r = parseMaestroOutput(fixture('maestro-output-pass.txt'))
  assert.ok(r.steps.length >= 20, `only ${r.steps.length} steps parsed`)
  assert.ok(r.steps.every((s) => s.status === 'COMPLETED' || s.status === 'SKIPPED'))
  assert.equal(r.failedStep, null)
  assert.ok(r.steps.some((s) => s.status === 'SKIPPED'), 'the skipped conditional steps are kept')
})

test('parseMaestroOutput on maestro-output-fail.txt names the failed step', () => {
  const r = parseMaestroOutput(fixture('maestro-output-fail.txt'))
  assert.equal(r.failedStep, 'Tap on "Normal order"')
})

test('runMaestroFlow builds the command with --device, --debug-output and -e pairs', async () => {
  const calls = []
  const exec = async (cmd, args) => (calls.push({ cmd, args }), { stdout: fixture('maestro-output-pass.txt'), code: 0 })
  await runMaestroFlow({
    maestroBin: '/opt/maestro',
    device: 'SER1',
    flow: 'flows/maestro/user-login.yaml',
    env: { PHONE: '9000000001', OTP: '4321' },
    debugDir: '/tmp/dbg',
    exec
  })
  const { cmd, args } = calls[0]
  assert.equal(cmd, '/opt/maestro')
  assert.deepEqual(args.slice(0, 5), ['--device', 'SER1', 'test', '--debug-output', '/tmp/dbg'])
  assert.equal(args.at(-1), 'flows/maestro/user-login.yaml')
  const otpArgs = args.filter((a) => a.includes('4321'))
  assert.deepEqual(otpArgs, ['OTP=4321'])
  assert.equal(args[args.indexOf('OTP=4321') - 1], '-e')
})

test('runMaestroFlow result does not contain env values', async () => {
  const exec = async () => ({ stdout: fixture('maestro-output-pass.txt'), code: 0 })
  const r = await runMaestroFlow({ maestroBin: 'm', device: 'S', flow: 'f.yaml', env: { OTP: '4321' }, debugDir: '/tmp/d', exec })
  assert.ok(!JSON.stringify(r).includes('4321'))
  assert.equal(r.passed, true)
  assert.equal(typeof r.durationMs, 'number')
})

test('runMaestroFlow reports a failed flow with the failed step', async () => {
  const exec = async () => ({ stdout: fixture('maestro-output-fail.txt'), code: 1 })
  const r = await runMaestroFlow({ maestroBin: 'm', device: 'S', flow: 'f.yaml', env: {}, debugDir: '/tmp/d', exec })
  assert.equal(r.passed, false)
  assert.equal(r.failedStep, 'Tap on "Normal order"')
})

test('readHierarchy parses the JSON that follows any warning lines', async () => {
  const exec = async () => ({ stdout: 'WARNING: something\n{"attributes":{"x":"1"},"children":[]}', code: 0 })
  const h = await readHierarchy({ maestroBin: 'm', device: 'S', exec })
  assert.equal(h.attributes.x, '1')
})

const flows = () => readdirSync(FLOW_DIR).filter((f) => f.endsWith('.yaml'))
const PARAMS = ['PICK', 'DAY', 'EXPECT_CANCEL', 'PHONE', 'OTP', 'PASSWORD', 'PICKUP_CODE', 'UNLOAD_OTP', 'WEIGHT_KG', 'SLOT', 'EXEC_PAYMENT', 'EDGE_CASES', 'CUSTOMER_PAYOUT', 'MATERIAL', 'WAREHOUSE', 'PLACE', 'RESULT', 'BUSINESS_NAME', 'CITY', 'UPI_ID', 'ADDRESS_LINE']

test('the nineteen phone flows exist', () => {
  assert.deepEqual(flows().sort(), [
    'dismiss-battery.yaml',
    'pickup-business-collect.yaml',
    'pickup-collect.yaml',
    'pickup-handover.yaml',
    'pickup-login-check.yaml',
    'pickup-trip.yaml',
    'user-business-place-order.yaml',
    'user-business-register.yaml',
    'user-business-rules-check.yaml',
    'user-closeout.yaml',
    'user-login.yaml',
    'user-payout-options.yaml',
    'user-place-order.yaml',
    'user-rules-check.yaml',
    'user-schedule-screen.yaml',
    'user-serviceability-check.yaml',
    'user-try-confirm.yaml',
    'warehouse-stock-summary.yaml',
    'warehouse-unload.yaml'
  ])
})

test('every flow except the sub-flow has a guarded login branch', () => {
  for (const f of flows().filter((x) => x !== 'dismiss-battery.yaml' && x !== 'pickup-login-check.yaml')) {
    const text = readFileSync(new URL(f, FLOW_DIR), 'utf8')
    assert.match(text, /appId: com\.ecocrew\./, `${f}: appId`)
    assert.match(text, /when:\s*\n\s*visible: "(WELCOME TO ECOCREW|Enter Mobile Number)"/, `${f}: guarded login branch`)
  }
})

test('flows only reference documented parameters', () => {
  for (const f of flows()) {
    const text = readFileSync(new URL(f, FLOW_DIR), 'utf8')
    for (const m of text.matchAll(/\$\{\s*([A-Z_]+)/g)) assert.ok(PARAMS.includes(m[1]), `${f} uses undocumented ${m[1]}`)
  }
})

test('selectors for labels with hidden characters use wildcards', () => {
  const all = flows().map((f) => readFileSync(new URL(f, FLOW_DIR), 'utf8')).join('\n')
  assert.match(all, /Normal order\.\*/)
  assert.match(all, /Independent house\.\*/)
  assert.match(all, /\.\*No tip/)
  assert.doesNotMatch(all, /tapOn: "Normal order"\s*$/m)
})

test('every flow that launches an app clears its state, so a stale saved login cannot end the flow half-way', () => {
  for (const f of flows()) {
    const text = readFileSync(new URL(f, FLOW_DIR), 'utf8')
    if (!/^- launchApp/m.test(text)) continue
    assert.match(text, /- launchApp:\s*\n\s+clearState: true\s*\n\s+permissions:/, `${f}: launchApp must set clearState: true`)
  }
})

test('prompts that appear a moment after launch (onboarding tour, battery dialog) are waited for, optionally, before being dismissed', () => {
  const tour = readFileSync(new URL('warehouse-unload.yaml', FLOW_DIR), 'utf8')
  assert.match(tour, /extendedWaitUntil:\s*\n\s+visible: "Skip"\s*\n\s+timeout: \d+\s*\n\s+optional: true/)
  const battery = readFileSync(new URL('dismiss-battery.yaml', FLOW_DIR), 'utf8')
  assert.match(battery, /extendedWaitUntil:\s*\n\s+visible: "Let app always run in background\?"\s*\n\s+timeout: \d+\s*\n\s+optional: true/)
})

test('User App flows wait optionally for the "Explore Ecocrew" coachmark and skip it before touching the home screen', () => {
  for (const f of ['user-login.yaml', 'user-place-order.yaml', 'user-closeout.yaml']) {
    const text = readFileSync(new URL(f, FLOW_DIR), 'utf8')
    assert.match(text, /extendedWaitUntil:\s*\n\s+visible: "Explore Ecocrew"\s*\n\s+timeout: \d+\s*\n\s+optional: true\s*\n- runFlow:\s*\n\s+when:\s*\n\s+visible: "Explore Ecocrew"\s*\n\s+commands:\s*\n\s+- tapOn: "Skip"/, `${f}: coachmark skip missing`)
  }
})

test('the rules-check flow asserts the cancel button both ways and never taps Cancel Pickup', () => {
  const text = readFileSync(new URL('user-rules-check.yaml', FLOW_DIR), 'utf8')
  assert.match(text, /assertVisible: "Cancel Pickup"/)
  assert.match(text, /assertNotVisible: "Cancel Pickup"/)
  assert.match(text, /assertNotVisible: "Raise Request"/)
  assert.doesNotMatch(text, /tapOn: "Cancel Pickup"/)
})

test('pickup-collect scrolls to the chosen material before tapping it (items below the fold, e.g. Newspapers)', () => {
  const text = readFileSync(new URL('pickup-collect.yaml', FLOW_DIR), 'utf8')
  assert.match(text, /scrollUntilVisible:\s*\n\s+element: \$\{MATERIAL\}\s*\n\s+centerElement: true\s*\n- tapOn: \$\{MATERIAL\}/)
})

test('user-closeout only taps "No tip" when the tip choice is on screen (small orders show no tip option)', () => {
  const text = readFileSync(new URL('user-closeout.yaml', FLOW_DIR), 'utf8')
  assert.match(text, /- runFlow:\s*\n\s+when:\s*\n\s+visible: "\.\*No tip"\s*\n\s+commands:\s*\n\s+- tapOn: "\.\*No tip"/)
})

test('a Maestro that cannot start says so, instead of leaving the failed step unknown', async () => {
  const exec = async () => ({ stdout: 'spawn maestro ENOENT', code: 127 })
  const r = await runMaestroFlow({ maestroBin: 'maestro', device: 'D', flow: 'f.yaml', env: {}, debugDir: '/tmp/eqa-dbg-none', exec, secrets: [] })
  assert.equal(r.passed, false)
  assert.match(r.failedStep, /Maestro could not be started.*MAESTRO_BIN/)
})

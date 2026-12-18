/**
 * `ecocrew check`: one readiness answer before a run. It joins what used to be three commands (the machine and setup checks, the
 * per-check requirement gate, and the read-only B2C preflight) and ends in one verdict line. Pure here: the CLI gathers the parts
 * (src/doctor.mjs, src/needs.mjs, src/preflight.mjs) and this module decides and formats, so it is tested without a browser or phone.
 */
import { ENV_FIELDS } from './config.mjs'

/** Secrets read from env only. Their values are never read here: only whether they are set. */
export const SECRET_VARS = ['ECOCREW_SUPERADMIN_PASSWORD', 'ECOCREW_SUBADMIN_PASSWORD', 'ECOCREW_CUSTOMER_OTP', 'ECOCREW_EXECUTIVE_PASSWORD', 'ECOCREW_MANAGER_PASSWORD', 'MAESTRO_BIN']

/** Variables only the phone apps use: a Web Admin check does not list them as missing (it would read as something to fix). */
export const PHONE_VARS = ['ECOCREW_CUSTOMER_MOBILE', 'ECOCREW_EXECUTIVE_MOBILE', 'ECOCREW_MANAGER_MOBILE', 'ECOCREW_CUSTOMER_OTP', 'ECOCREW_EXECUTIVE_PASSWORD', 'ECOCREW_MANAGER_PASSWORD', 'MAESTRO_BIN']

/**
 * Which variables the tester has set, by name only, and where they were read from. Values never leave this function: a chat or a
 * report can show this list safely. With the web profile, unset phone variables are left out of `notSet`.
 */
export function envSummary(env = process.env, { file = null, profile = 'full' } = {}) {
  const names = [...ENV_FIELDS.map(([name]) => name), ...SECRET_VARS]
  const isSet = (n) => String(env[n] ?? '').trim() !== ''
  return { file, set: names.filter(isSet), notSet: names.filter((n) => !isSet(n) && (profile === 'full' || !PHONE_VARS.includes(n))) }
}

/** The three settings every run needs. Missing ones are shown as a .env snippet the tester can paste (names and placeholders only). */
export const CORE_VARS = [
  ['ECOCREW_ADMIN_URL', 'https://your-admin.example.com', (config) => config.env?.adminUrl],
  ['ECOCREW_SUPERADMIN_EMAIL', 'you@example.com', (config) => config.personas?.superAdmin?.email],
  ['ECOCREW_SUPERADMIN_PASSWORD', 'your-password', (_config, env) => env.ECOCREW_SUPERADMIN_PASSWORD]
]

/** Which of CORE_VARS are not set: the URL and email may come from --url or the config file, the password only from env. */
export function missingCoreVars(config = {}, env = process.env) {
  return CORE_VARS.filter(([, , read]) => String(read(config, env) ?? '').trim() === '').map(([name]) => name)
}

/** A paste-ready block for ~/.ecocrew-qa/.env with only the missing names. Placeholders, never a real value. */
export function envSnippet(missing, file = '~/.ecocrew-qa/.env') {
  if (!missing?.length) return null
  const lines = CORE_VARS.filter(([name]) => missing.includes(name)).map(([name, example]) => `${name}=${example}`)
  return [`Open ${file} in a text editor (create it if it is not there), paste these lines and replace the examples with your own:`, '', ...lines.map((l) => `    ${l}`), '', 'Save the file, then run ecocrew check again.'].join('\n')
}

/** What the tester named after `check`: nothing (setup only), an order flow, or checks (a module list, --id, --tag). */
export function checkScope(argv, { isWebFlow, orderFlows }) {
  const first = argv[1] && !argv[1].startsWith('-') ? argv[1] : null
  const flag = (f) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] ?? null : null)
  if (first === 'order') throw new Error('Write the order flow alone: ecocrew check b2c  or  ecocrew check b2b')
  if (first && orderFlows.includes(first)) return { kind: 'order', flow: first }
  if (first && !isWebFlow(first)) throw new Error(`Unknown module "${first}". See the names with: ecocrew list`)
  if (first) return { kind: 'checks', flow: first }
  if (flag('--id')) return { kind: 'checks', id: flag('--id') }
  if (flag('--tag')) return { kind: 'checks', tag: flag('--tag') }
  return { kind: 'setup' }
}

/** The command that would run what was checked, so the verdict line can say what to type next. */
export function runCommandFor(scope, argv = []) {
  const extra = ['--with-phone', '--with-changes'].filter((f) => argv.includes(f))
  if (scope.kind === 'order') return `ecocrew order ${scope.flow}`
  if (scope.kind === 'checks') return ['ecocrew test', scope.flow ?? (scope.id ? `--id ${scope.id}` : `--tag ${scope.tag}`), ...extra].join(' ')
  return 'ecocrew list'
}

/**
 * The verdict from the parts. `setup` is the doctor's list; `gate` is checkRequirements' per-check list (or null); `preflight` is the
 * B2C preflight result (or null when it was not run, with `preflightNote` saying why). Ready = no setup line failed, nothing blocked,
 * no blocking preflight finding. A skipped check (an optional login not configured) never stops a run, so it is not a problem.
 */
export function buildCheckReport({ scope, profile, setup = [], env = null, gate = null, preflight = null, preflightNote = null, next = null, missingCore = [], envPath = null }) {
  const problems = []
  for (const c of setup) if (!c.ok) problems.push(`${c.id}: ${c.message}${c.fix ? ` (fix: ${c.fix})` : ''}`)
  const checks = (gate ?? []).map((g) => ({ id: g.id, status: g.status, mutates: g.mutates, missing: g.missing.map((m) => ({ what: m.what, fix: m.fix })), ask: g.ask.map((a) => ({ what: a.what, fix: a.fix })) }))
  const ready = checks.filter((c) => c.status === 'ready')
  const skipped = checks.filter((c) => c.status === 'skipped')
  const blocked = checks.filter((c) => c.status === 'blocked')
  for (const b of blocked) problems.push(`${b.id}: missing ${b.missing.map((m) => m.what).join(', ')}`)
  if (gate && !ready.length && !blocked.length) problems.push('none of the chosen checks can run with the logins you have (all would be skipped)')
  for (const b of preflight?.blocking ?? []) problems.push(`preflight: ${b}`)
  const ok = problems.length === 0
  return {
    ok,
    scope,
    profile,
    setup: setup.map((c) => ({ id: c.id, ok: c.ok, message: c.message, fix: c.fix ?? null })),
    env,
    checks: gate ? { ready: ready.length, skipped: skipped.length, blocked: blocked.length, asks: checks.reduce((n, c) => n + c.ask.length, 0), list: checks } : null,
    preflight: preflight ? { blocking: preflight.blocking ?? [], warnings: preflight.warnings ?? [], userApp: preflight.userApp ?? null } : null,
    preflightNote,
    problems,
    missingCore: ok ? [] : missingCore,
    envPath,
    next: ok ? next : null
  }
}

const mark = (ok) => (ok ? '✓' : '✗')

/** The report as plain text for a terminal or a chat: setup, .env, checks, preflight, then one verdict line. */
export function formatCheck(r) {
  const out = [`Setup (${r.profile === 'web' ? 'Web Admin only' : 'Web Admin and phone'}):`]
  for (const c of r.setup) out.push(`  ${mark(c.ok)} ${c.id}: ${c.message}${c.fix && !c.ok ? `\n      fix: ${c.fix}` : ''}`)
  if (r.env) {
    out.push('', `Your settings, ${r.env.file ? `from ${r.env.file}` : 'no .env file found'} (names only; values are never shown):`)
    out.push(`  set: ${r.env.set.join(', ') || 'nothing'}`)
    out.push(`  not set: ${r.env.notSet.join(', ') || 'nothing'}`)
  }
  if (r.checks) {
    const c = r.checks
    out.push('', `Checks: ${c.ready} ready, ${c.skipped} skipped, ${c.blocked} blocked`)
    for (const x of c.list) {
      out.push(`  ${x.status.padEnd(7)} ${x.id}${x.mutates ? ' (changes data)' : ''}`)
      for (const m of x.missing) out.push(`          missing ${m.what}: ${m.fix}`)
      for (const a of x.ask) out.push(`          you choose: ${a.what}: ${a.fix}`)
    }
  }
  if (r.preflight) {
    out.push('', 'Before the order (read-only, live):')
    for (const b of r.preflight.blocking) out.push(`  ✗ ${b}`)
    for (const w of r.preflight.warnings) out.push(`  ! ${w}`)
    if (!r.preflight.blocking.length && !r.preflight.warnings.length) out.push('  ✓ nothing open or missing')
  } else if (r.preflightNote) out.push('', `Before the order: ${r.preflightNote}`)
  const snippet = envSnippet(r.missingCore, r.envPath ?? r.env?.file ?? undefined)
  if (snippet) out.push('', snippet)
  out.push('', r.ok ? `Ready.${r.next ? ` Next: ${r.next}` : ''}` : `Not ready: ${r.problems.length} thing${r.problems.length === 1 ? '' : 's'} to fix (marked ✗ or blocked above).`)
  return out.join('\n')
}

/** Commands that are gone, and what to type instead. Typing one prints this and stops: there are no hidden aliases. */
export const REMOVED_COMMANDS = Object.freeze({
  init: 'ecocrew setup',
  doctor: 'ecocrew check',
  needs: 'ecocrew check <module>  (or --id <check>)',
  preflight: 'ecocrew check b2c',
  run: 'ecocrew test <module>, ecocrew audit, or ecocrew order b2c|b2b',
  chains: 'ecocrew list <module>, ecocrew list --map, or ecocrew test --id <check>'
})

export function removedMessage(word) {
  const instead = REMOVED_COMMANDS[word]
  return instead ? `"${word}" is no longer a command. Use: ${instead}` : null
}

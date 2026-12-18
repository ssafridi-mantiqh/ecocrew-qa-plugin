#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { loadConfig, chooseProfile, personaNames, validateConfig, missingTarget } from '../src/config.mjs'
import { resolveHome } from '../src/home.mjs'
import { loadEnvInto } from '../src/envfile.mjs'
import { sessionFilePath } from '../src/admin/session.mjs'
import { resolveApiBase, waitForApiBase } from '../src/apiguard.mjs'
import { partitionByPersonas } from '../src/chains/personas.mjs'
import { parseTerm, searchCity, summarizeFindings } from '../src/admin/diagnose.mjs'
import { dumpScreen, describeScreen } from '../src/adb_ui.mjs'
import { listDevices } from '../src/adb.mjs'
import { pickSerial } from '../src/runtime.mjs'
import { checkRequirements } from '../src/needs.mjs'
import { buildInventory } from '../src/registry/inventory.mjs'
import { readSidebar, readSidebarGroups } from '../src/admin/roles.mjs'
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { buildBugRows, toCsv, parseCsv, offerBugs, addManualBug } from '../src/bug-report.mjs'
import { realExec } from '../src/adb.mjs'
import { doctor } from '../src/doctor.mjs'
import { openRuntime } from '../src/runtime.mjs'
import { runPreflight } from '../src/preflight.mjs'
import { envSummary, checkScope, runCommandFor, buildCheckReport, formatCheck, removedMessage, missingCoreVars } from '../src/check.mjs'
import { runInterview, runWebInterview, saveConfig, parseSetupArgs, SETUP_FLAGS } from '../src/interview.mjs'
import { createInterface } from 'node:readline/promises'
import { join, dirname } from 'node:path'
import { createRunState, loadState } from '../src/state.mjs'
import { executeSteps, firstUnfinished } from '../src/orchestrator.mjs'
import { b2cSteps } from '../src/steps/b2c.mjs'
import { b2bSteps } from '../src/steps/b2b.mjs'
import { finishRun, writeProgress, setupFailed } from '../src/finish.mjs'
import { bundleFeedback } from '../src/feedback.mjs'
import { scrubDirectory } from '../src/redact-files.mjs'
import { applyOverrides, assertDataChangesAllowed } from '../src/safety.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { runChains } from '../src/chains/run.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { formatModuleMap, formatChainList } from '../src/chains/cli.mjs'
import { fileURLToPath } from 'node:url'
import { intakeCommand } from '../src/intake-cli.mjs'
import { prepareRunInputs, inputsRecord, saveInputs } from '../src/inputs/store.mjs'
import { mergeInputs } from '../src/inputs/declare.mjs'
import { displayValue } from '../src/inputs/kinds.mjs'
import { ORDER_FLOWS, isWebFlow, chainsForFlow, formatFlowMenu, selectForTest } from '../src/chains/flows.mjs'
import { withEdgeCases } from '../src/edgecases.mjs'
import { runEdgeCaseCommand, latestRunId } from '../src/edgecases-cli.mjs'
import { makeConfirm, hasTerminal } from '../src/confirm.mjs'
import { createGates, parseGateArgs } from '../src/human-gate.mjs'
import { planBootstrap, upsertEnv, runBootstrap, loginStatus, parseOnly } from '../src/admin/bootstrap.mjs'

const USAGE = [
  'Usage: ecocrew <command>',
  '  setup [--url <adminUrl>] [--env <name>] [--email <superAdmin>] [--login name=email] [--city <c>] [--profile web]   save your admin URL and logins (no passwords)',
  '  check [<module>|b2c|b2b] [--id <check>] [--tag <suite>] [--with-phone] [--with-changes] [--profile web|full] [--json]   is everything ready? setup, your .env, and what the chosen checks need',
  '  list [<module>] [--map]               what you can test; a module\'s checks in plain words; which checks touch each module',
  '  intake <module> | --id <check> | --tag <suite> [--set id=value] [--defaults] [--no-live] [--run]   choose what to test with (city, group, order, ...) and save it for the run',
  '  test <module|a,b|all> | --id <check> | --tag <suite> [--with-phone] [--with-changes] [--yes] [--set id=value] [--inputs <runId>]   run checks on the web admin; read-only unless --with-changes',
  '  audit [--with-phone]                  whole-site page checks: titles, refresh, forms, filters, search, access (read-only)',
  '  order b2c|b2b [--yes] [--resume <runId>] [--cancel-on-stop]   place and finish a real sandbox order (needs the phone, changes data)',
  '  report                                the result and path of the latest report',
  '  bug [--from <runId>] [--existing <csv>] [--include-known] | bug add   save the bugs from a run / add one you found by hand',
  '  edgecase add|list|suggest [--from <runId>] [--accept 1,3]   your own extra checks for the order flows',
  '  bootstrap [--only executive,manager,subadmin] [--warehouse <name>] [--admin-role <role>] [--no-admin] [--yes]   create the QA logins a new environment lacks',
  '  discover | diagnose --order <id>|--phone <mobile> [--all-cities] | screen | feedback <runId> | scrub-runs',
  'Every command takes --url <adminUrl>, --env <name> and --city <name> for one run. `ecocrew help <command>` explains one command.'
].join('\n')

/** One line per command, shown by `<command> --help` and `help <command>`. */
const ABOUT = {
  setup: 'Save the admin URL and logins to your config (no passwords). With flags (or no terminal) it asks nothing: --url <adminUrl> the Web Admin to test; --env <name> also save that URL under a name for --env later; --email <email> the Super Admin login; --login name=email another admin login (e.g. subAdmin=qa@x.in); --city <name> the city to test in; --profile web ask only the Web Admin questions. The same values can live in ~/.ecocrew-qa/.env instead (ECOCREW_ADMIN_URL, ECOCREW_SUPERADMIN_EMAIL, ECOCREW_CITY, ...; see .env.example).',
  check: 'Say whether a run can start, in one place: Node, the admin URL and your passwords (and the phone, apps and Maestro when the run needs them); which variables your .env sets (names only); for a module, --id or --tag, what each check still needs (ready, skipped for a login you did not configure, or blocked); for b2c, a read-only look at the admin and the User App for an open order, the city, the warehouse and the slot limit. Ends with "Ready" and the command to run, or what to fix. Changes nothing. --json prints the same as JSON for an agent.',
  list: 'What you can test. `list <module>` describes that module\'s checks (phone? changes data? which login?); `list --map` shows which checks touch each module and how many modules are covered.',
  intake: 'Ask the values the chosen checks need (a city, a group, an order, an executive, ...), offering what the admin lists now as numbered choices (read-only, as the Super Admin; --no-live to type them), and save them as runs/<runId>/inputs.json. Then run with --inputs <runId>, or add --run. Without a terminal it prints the questions as JSON; answer with --set id=value (a value or its pick number) or --defaults.',
  test: 'Run checks on the web admin: a module (groups, roles, rate-card, ...), several with commas (one sign-in), `all`, one check with --id <check>, or a suite with --tag <suite>. A module or `all` is read-only and needs no phone unless --with-phone / --with-changes say so.',
  audit: 'Whole-site page checks: titles, refresh, forms, filters, search, access. Read-only; it visits many pages, so it takes longer than a module test. Module checks are `ecocrew test <module>`.',
  order: 'Place and finish a real sandbox order, b2c or b2b. Needs the phone and changes sandbox data; asks first.',
  report: 'Show the result and path of the latest report.',
  bug: 'Save the bugs from a run as a CSV, or add one you found by hand with `bug add`.',
  edgecase: 'Add or list your own extra checks for the order flows.',
  bootstrap: 'Create the QA executive, manager and franchise admin a new environment lacks (--only executive,manager,subadmin for a subset). Logins already in your .env are kept; new ones are added to ~/.ecocrew-qa/.env and your config.',
  discover: 'Read-only: sign in as the Super Admin and print the live cities, sidebar and API base.',
  diagnose: 'Read-only: find where an order id or customer mobile is in the B2C and B2B lists.',
  screen: 'Print what is on the connected phone and where to tap (adb only).',
  feedback: 'Bundle a run (redacted) to send back.',
  'scrub-runs': 'Remove your passwords and codes from older runs/ folders.'
}

const home = resolveHome()
const CONFIG_PATH = home.configPath()
const RUNS = home.runsDir()

/** Loads ~/.ecocrew-qa/.env (or ./.env when that is missing) and returns which file it read, for `check` to name. */
function loadEnvFile() {
  for (const f of [home.envPath(), '.env']) if (existsSync(f)) { loadEnvInto(f); return f }
  return null
}

/** End-of-run bugs file: --save-bugs / --no-save-bugs decide; without a terminal, or with ECOCREW_NON_INTERACTIVE=1 (an agent), save without asking so the run never waits on stdin. */
function bugSaveMode(argv) {
  if (argv.includes('--no-save-bugs')) return 'no'
  return argv.includes('--save-bugs') || !hasTerminal() ? 'yes' : 'ask'
}

async function main(argv) {
  const [cmd] = argv
  const asksHelp = argv.includes('--help') || argv.includes('-h')
  // the old names are gone on purpose (two names for one thing confused testers): say what to type instead
  if (removedMessage(cmd)) { console.error(removedMessage(cmd)); return 2 }
  if (cmd === 'test' && ORDER_FLOWS.includes(argv[1])) { console.error(`${argv[1]} places a real order: use "ecocrew order ${argv[1]}".`); return 2 }
  if (cmd === 'order' && !asksHelp && !ORDER_FLOWS.includes(argv[1])) { console.error('Say which order: ecocrew order b2c  or  ecocrew order b2b. To check a module use "ecocrew test <module>".'); return 2 }
  const envFile = loadEnvFile()
  let config = loadConfig(existsSync(CONFIG_PATH) ? CONFIG_PATH : undefined)
  const hasSession = (persona) => existsSync(sessionFilePath(home.sessionsDir(), config.env.adminUrl, persona))
  // setup's --url/--env/--city are what to save, not overrides for this run (an unsaved --env name would throw here)
  if (cmd !== 'setup') try { config = applyOverrides(config, argv) } catch (err) { console.error(err.message); return 2 }
  const allowProduction = argv.includes('--allow-production-writes')
  // help never starts a prompt or a browser: print and leave (agents in a non-interactive shell would hang otherwise)
  if (asksHelp || cmd === 'help' || !cmd) {
    const topic = cmd === 'help' ? argv[1] : cmd
    if (removedMessage(topic)) { console.log(removedMessage(topic)); return 0 }
    console.log(ABOUT[topic] ? `${topic}: ${ABOUT[topic]}\n\n${USAGE}` : USAGE)
    return 0
  }
  const loadAll = () => loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
  if (cmd === 'list') {
    let chains
    try { chains = loadAll() } catch (err) { console.error(err.message); return 2 }
    if (argv.includes('--map')) { console.log(formatModuleMap(chains)); return 0 }
    const module = argv[1] && !argv[1].startsWith('-') ? argv[1] : null
    if (!module) { console.log(formatFlowMenu()); return 0 }
    if (ORDER_FLOWS.includes(module)) { console.log(`${module}: a real order, end to end on the phone (changes sandbox data). Check it first with: ecocrew check ${module}`); return 0 }
    if (!isWebFlow(module)) { console.error(`Unknown module "${module}".\n${formatFlowMenu()}`); return 2 }
    try { console.log(formatChainList(chainsForFlow(chains, module, { withPhone: true, withChanges: true }))) } catch (err) { console.error(err.message); return 2 }
    console.log(`\nRun the read-only, no-phone ones with: ecocrew test ${module}  (add --with-phone or --with-changes for the others)`)
    return 0
  }
  if (cmd === 'intake') {
    let chains
    try { chains = loadAll() } catch (err) { console.error(err.message); return 2 }
    const rl = hasTerminal() ? createInterface({ input: process.stdin, output: process.stdout }) : null
    try {
      return await intakeCommand(argv, {
        chains,
        config,
        runsDir: RUNS,
        newRunId: () => createRunState(config).runId,
        isTTY: Boolean(rl),
        ask: (text) => rl.question(text ? `${text}\n> ` : '> '),
        log: (m) => console.error(m),
        out: (m) => console.log(m),
        rerun: (next) => main(next),
        openSession: async () => {
          if (missingTarget(config)) throw new Error(missingTarget(config))
          const rt = await openRuntime({ config, env: process.env, needPhone: false, sessionsDir: home.sessionsDir(), personas: ['superAdmin'] })
          return { session: rt.sessions.superAdmin, close: () => rt.close() }
        }
      })
    } finally { rl?.close() }
  }
  if (cmd === 'test' && !argv[1]) { console.log(formatFlowMenu()); console.error('\nSay what to test: ecocrew test <module>'); return 2 }
  const needsTarget = ['test', 'audit', 'order', 'discover', 'diagnose', 'bootstrap'].includes(cmd)
  if (needsTarget && missingTarget(config)) { console.error(`Cannot start: ${missingTarget(config)}`); return 2 }
  if (['setup', 'check', 'test', 'audit', 'order'].includes(cmd) && !argv.includes('--json')) {
    console.log(`State: ${home.root}`)
  }
  if (cmd === 'setup') {
    const existingConfig = existsSync(CONFIG_PATH) ? config : null
    // flags, or no terminal to answer on (an agent's shell): save in one shot, never open a prompt
    if (SETUP_FLAGS.some((f) => argv.includes(f)) || !hasTerminal()) {
      let saved
      try { saved = parseSetupArgs(argv, existingConfig) } catch (err) { console.error(err.message); return 2 }
      mkdirSync(dirname(CONFIG_PATH), { recursive: true })
      saveConfig(CONFIG_PATH, saved.config)
      for (const w of saved.warnings) console.log(`Warning: ${w}`)
      console.log(`Saved ${CONFIG_PATH} (admin ${saved.config.env.adminUrl}). Passwords are never saved here: put them in your .env (see .env.example).`)
      return 0
    }
    const yes = argv.includes('--yes')
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const ask = (question, def) => rl.question(`${question}${def !== '' ? ` [${def}]` : ''}: `)
    try {
      const answered = argv.includes('--profile') && argv[argv.indexOf('--profile') + 1] === 'web' ? await runWebInterview({ ask, existing: existingConfig }) : await runInterview({ ask, existing: existingConfig, yes })
      mkdirSync(dirname(CONFIG_PATH), { recursive: true })
      saveConfig(CONFIG_PATH, answered)
      console.log(`Saved ${CONFIG_PATH}. Passwords are never saved here: put them in your .env (see .env.example).`)
      return 0
    } finally {
      rl.close()
    }
  }
  if (cmd === 'edgecase') {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    try { return await runEdgeCaseCommand({ argv, config, home, runsDir: RUNS, ask: (q) => rl.question(q), interactive: hasTerminal(), stepIds: { b2c: b2cSteps.map((s) => s.id), b2b: b2bSteps.map((s) => s.id) }, secrets: Object.entries(process.env).filter(([k]) => /^ECOCREW_.*(PASSWORD|OTP)$/.test(k)).map(([, v]) => v).filter(Boolean), log: console.log, error: console.error }) } finally { rl.close() }
  }
  if (cmd === 'order') {
    let flowSteps = { b2c: b2cSteps, b2b: b2bSteps }[argv[1]]
    // the tester's own edge cases (ecocrew.edgecases.yaml), merged in after the steps they name; none when the file does not exist
    try { flowSteps = withEdgeCases(flowSteps, argv[1], config, { baseDir: home.root }) } catch (err) { console.error(err.message); return 2 }
    try { assertDataChangesAllowed(config, { changesData: true, allowProduction }) } catch (err) { console.error(err.message); return 2 }
    const yes = argv.includes('--yes')
    const resumeId = argv.includes('--resume') ? argv[argv.indexOf('--resume') + 1] : null
    const state = createRunState(config)
    let resumeFrom
    if (resumeId) {
      const previous = loadState(join(RUNS, resumeId, 'run_state.json'))
      state.values = { ...previous.values }
      resumeFrom = firstUnfinished(flowSteps.map((s) => s.id), previous.steps)
      console.log(`Resuming ${resumeId} from step: ${resumeFrom ?? '(nothing left to run)'}`)
    }
    const runDir = join(RUNS, state.runId)
    const secrets = Object.entries(process.env).filter(([k]) => /^ECOCREW_.*(PASSWORD|OTP)$/.test(k)).map(([, v]) => v).filter(Boolean)
    let rt
    try { rt = await openRuntime({ config, env: process.env, sessionsDir: home.sessionsDir() }) } catch (err) { return setupFailed({ state, runDir, secrets, error: err }) }
    console.log(`Live report (updated after every step): ${join(runDir, 'report.md')}`)
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const confirm = makeConfirm({ rl, yes })
    try {
      const ctx = { config, state, sessions: rt.sessions, maestro: rt.maestro, exec: rt.exec, env: process.env, secrets, runDir, confirm, log: console.log, checkpoint: () => writeProgress({ state, runDir, secrets }) }
      if (resumeFrom === undefined && resumeId) return 0
      await executeSteps(flowSteps, ctx, { resumeFrom })
      const code = finishRun({ state, runDir, config, rt, secrets })
      await offerBugs({ state, runDir, confirm, secrets, save: bugSaveMode(argv) })
      return code
    } finally {
      rl.close()
      await rt.close()
    }
  }
  if (cmd === 'test' || cmd === 'audit') {
    // `audit` is the whole-site page crawl: `test audit` by its own name, so a module test never turns into a crawl
    const words = cmd === 'audit' ? ['test', 'audit', ...argv.slice(1)] : argv
    const args = { yes: argv.includes('--yes') }
    let chains
    let allChains
    let label
    try {
      if (argv.includes('--resume')) throw new Error('--resume is for the order flows; run the checks again instead')
      chains = loadAll()
      allChains = chains
      ;({ picked: chains, label } = selectForTest(chains, words))
      if (!chains.length) throw new Error('No checks match: nothing to run')
    } catch (err) {
      console.error(err.message)
      return 2
    }
    // the values the tester gave (ecocrew intake, --inputs, --set), checked against what these chains declare; a given city is the run's city
    const declared = mergeInputs(chains)
    const given = prepareRunInputs({ argv, declared, config, runsDir: RUNS })
    if (given.errors.length) { console.error(`Cannot start: check the inputs\n${given.errors.map((e) => `  - ${e}`).join('\n')}`); return 2 }
    config = given.config
    const changesData = chains.some((c) => c.needs?.mutates)
    try { assertDataChangesAllowed(config, { changesData, allowProduction }) } catch (err) { console.error(err.message); return 2 }
    const needPhone = chains.some((c) => c.needs?.phone?.length)
    let profile
    try { profile = chooseProfile({ argv, needsPhone: needPhone }) } catch (err) { console.error(err.message); return 2 }
    const { run: personaOk, skipped: personaSkipped } = partitionByPersonas(chains, personaNames(config))
    const gate = checkRequirements({ chains: personaOk, config, env: process.env, hasSession, inputs: given.values })
    const blocked = gate.filter((g) => g.status !== 'ready').map((g) => ({ id: g.id, reason: `missing ${g.missing.map((m) => m.what).join(', ')}` }))
    const runnable = personaOk.filter((c) => !blocked.some((b) => b.id === c.id))
    const skipped = [...personaSkipped, ...blocked]
    // only the logins the chains that will run actually use need a password
    // a login no chain names is not opened (one window fewer); with none named, the super admin reads the pages
    const named = [...new Set(runnable.flatMap((c) => c.needs.personas ?? []))].filter((p) => personaNames(config).includes(p))
    const neededPersonas = named.length ? named : ['superAdmin']
    if (profile === 'web') {
      const problems = validateConfig(config, process.env, { profile, personas: neededPersonas, hasSession })
      if (problems.length) { console.error(`Cannot start (web profile):\n${problems.map((p) => `  - ${p}`).join('\n')}`); return 2 }
    }
    for (const g of gate) for (const a of g.ask) console.log(`ask ${g.id}: ${a.what} is not set. ${a.fix}`)
    if (!runnable.length) { console.error(`Nothing can run with the configured logins:\n${skipped.map((x) => `  - ${x.id}: ${x.reason}`).join('\n')}`); return 2 }
    for (const x of skipped) console.log(`skip ${x.id}: ${x.reason}`)
    chains = runnable
    console.log(`Testing ${label === 'all' ? 'all modules' : label}: ${chains.length} check${chains.length === 1 ? '' : 's'}, ${changesData ? 'CHANGES sandbox data' : 'read-only'}, ${needPhone ? 'needs the phone' : 'no phone'}. Target: ${new URL(config.env.adminUrl).host}\n  ${chains.map((c) => c.id).join(', ')}`)
    const state = createRunState(config)
    if (given.runId) state.runId = given.runId // the intake's folder: inputs.json and the run's files side by side
    state.skippedChains = skipped
    state.profile = profile
    state.personasRun = neededPersonas
    const runDir = join(RUNS, state.runId)
    const saveRunInputs = () => { const rec = inputsRecord({ runId: state.runId, chains: chains.map((c) => c.id), given: given.values, used: state.inputsUsed ?? {}, declared }); state.inputs = Object.fromEntries(Object.entries(rec.inputs).map(([id, e]) => [id, { ...e, value: displayValue(e.kind, e.value) }])); if (Object.keys(rec.inputs).length || declared.length) saveInputs(runDir, rec) }
    saveRunInputs()
    const secrets = Object.entries(process.env).filter(([k]) => /^ECOCREW_.*(PASSWORD|OTP)$/.test(k)).map(([, v]) => v).filter(Boolean)
    let rt
    try { rt = await openRuntime({ config, env: process.env, needPhone: chains.some((c) => c.needs?.phone?.length), sessionsDir: home.sessionsDir(), personas: neededPersonas }) } catch (err) { return setupFailed({ state, runDir, secrets, error: err }) }
    console.log(`Live report (updated after every step): ${join(runDir, 'report.md')}`)
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    try {
      const ctx = { checkpoint: () => writeProgress({ state, runDir, secrets }), config, state, inputs: given.values, sessions: rt.sessions, maestro: rt.maestro, exec: rt.exec, env: process.env, secrets, runDir, gates: createGates(parseGateArgs(argv)), confirm: makeConfirm({ rl, yes: args.yes }), log: console.log }
      // detection needs a few API calls: wait until its answer has settled (at most 8 s), not a fixed 4 s
      if (!config.env.apiBase) await waitForApiBase(() => Object.values(rt.sessions).map((x) => x.detectedApiBase()).find(Boolean) ?? null, (ms) => Object.values(rt.sessions)[0].page.waitForTimeout(ms))
      // no city configured: {{city}} uses the one the admin header shows now (live state), so it is never an empty name. Only
      // {{city}}: config.city.name stays empty, so no login is switched to that city before each step (a franchise admin may not have it).
      if (!config.city?.name) {
        const shown = await Object.values(rt.sessions)[0].currentCity().catch(() => null)
        if (shown) {
          state.headerCity = shown
          ;(state.notes ??= []).push(`city.name is not set, so this run's checks that name a city used the one the admin header showed: ${shown}. Set city.name (or ECOCREW_CITY) to choose another.`)
          console.log(`City: ${shown} (from the admin header; city.name is not set)`)
        }
      }
      try {
        const api = resolveApiBase({ config, sessions: rt.sessions, changesData, allowProduction })
        state.apiBase = { value: api.apiBase, source: api.source }
        if (api.warning) (state.notes ??= []).push(api.warning)
        console.log(`API base: ${api.apiBase || '(unknown)'} (${api.source})`)
      } catch (err) { console.error(err.message); return 2 }
      try {
        const sidebars = {}
        const groups = {}
        for (const [persona, session] of Object.entries(rt.sessions)) {
          // the landing page already shows the sidebar: no second dashboard load (and its 26 analysis calls) per login
          try { await session.ensureShell(); sidebars[persona] = await readSidebar(session); groups[persona] = await readSidebarGroups(session) } catch { sidebars[persona] = null }
        }
        const routeData = JSON.parse(readFileSync(fileURLToPath(new URL('../data/routes.json', import.meta.url)), 'utf8'))
        state.inventory = buildInventory({ sidebars, routes: routeData.routes, groups, external: routeData.external ?? [] })
      } catch { /* the inventory is context only */ }
      state.chainMeta = [...chains, ...skipped.map((x) => allChains.find((c) => c.id === x.id)).filter(Boolean)].map((c) => ({ id: c.id, kind: c.kind, connects: c.connects, tags: c.tags ?? [], needs: { personas: c.needs.personas }, inputs: (c.inputs ?? []).map((i) => i.id) }))
      state.chainsRun = [...chains.map((c) => c.id), ...skipped.map((x) => x.id)]
      await runChains(ctx, chains, VOCABULARY)
      saveRunInputs()
      const code = finishRun({ state, runDir, config, rt, secrets })
      await offerBugs({ state, runDir, confirm: ctx.confirm, secrets, save: bugSaveMode(argv) })
      return code
    } finally {
      rl.close()
      await rt.close()
    }
  }
  if (cmd === 'report') {
    const id = latestRunId(RUNS)
    if (!id) { console.error('No run yet. Start one with: ecocrew test all'); return 2 }
    const path = join(RUNS, id, 'report.md')
    console.log(`${readFileSync(path, 'utf8').split('\n')[0].replace(/^# /, '')}\nReport: ${path}`)
    const html = join(RUNS, id, 'report.html')
    if (existsSync(html)) console.log(`HTML report: ${html}`)
    return 0
  }
  if (cmd === 'diagnose') {
    let want
    try { want = parseTerm(argv) } catch (err) { console.error(err.message); return 2 }
    const problems = validateConfig(config, process.env, { profile: 'web', personas: ['superAdmin'], hasSession })
    if (problems.length) { console.error(problems.join('\n')); return 2 }
    const rt = await openRuntime({ config, env: process.env, needPhone: false, sessionsDir: home.sessionsDir(), personas: ['superAdmin'] })
    try {
      const s = rt.sessions.superAdmin
      const cities = argv.includes('--all-cities') ? await (async () => { await s.goto('/dashboard'); return s.cityOptions() })() : [config.city.name || (await s.currentCity())]
      const results = []
      for (const city of cities) { console.log(`Searching ${city}...`); results.push(...await searchCity(s, city, want, console.log)) }
      console.log(summarizeFindings(want, results).join('\n'))
      console.log('Read-only: nothing was changed.')
      return 0
    } finally { await rt.close() }
  }
  if (cmd === 'screen') {
    try {
      const serial = pickSerial(await listDevices(realExec), config.device?.serial)
      console.log(describeScreen(await dumpScreen({ exec: realExec, serial })).join('\n'))
      return 0
    } catch (err) { console.error(err.message); return 1 }
  }
  if (cmd === 'discover') {
    const problems = validateConfig(config, process.env, { profile: 'web', personas: ['superAdmin'], hasSession })
    if (problems.length) { console.error(problems.join('\n')); return 2 }
    const rt = await openRuntime({ config, env: process.env, needPhone: false, sessionsDir: home.sessionsDir(), personas: ['superAdmin'] })
    try {
      const s = rt.sessions.superAdmin
      await s.goto('/dashboard')
      const out = { cities: await s.cityOptions().catch(() => []), sidebar: await readSidebar(s), groups: await readSidebarGroups(s), apiBase: s.detectedApiBase?.() ?? null }
      console.log(JSON.stringify(out, null, 2))
      console.log('\nThese are read from the live admin. Use a city name for city.name or city.comparisonName in your config.')
      return 0
    } finally { await rt.close() }
  }
  if (cmd === 'bootstrap') {
    // creates the QA executive, warehouse manager and franchise admin that this environment lacks, from the Super Admin
    const flag = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null)
    let only
    try { only = parseOnly(flag('--only')) } catch (err) { console.error(err.message); return 2 }
    const status = loginStatus(config, process.env)
    const envVars = { executive: 'ECOCREW_EXECUTIVE_MOBILE / ECOCREW_EXECUTIVE_PASSWORD', manager: 'ECOCREW_MANAGER_MOBILE / ECOCREW_MANAGER_PASSWORD', subAdmin: 'ECOCREW_SUBADMIN_EMAIL / ECOCREW_SUBADMIN_PASSWORD' }
    for (const [kind, st] of Object.entries(status)) if (st === 'partial' && (!only || only.includes(kind))) console.log(`Skipping ${kind}: only half of ${envVars[kind]} is set. Fill in the other one, or remove both to let bootstrap create a new ${kind}.`)
    const have = Object.fromEntries(Object.entries(status).map(([k, st]) => [k, st !== 'missing']))
    // --no-admin: skip the franchise admin (the UI cannot give it a warehouse, so it sees nothing)
    if (argv.includes('--no-admin')) have.subAdmin = true
    const plan = planBootstrap(have, only)
    if (!plan.length) { console.log('Nothing to create: the logins asked for are already in your .env or config.'); return 0 }
    if (!config.city?.name) { console.error('Set the city first (--city <name> or city.name in your config): the new logins are created in that city.'); return 2 }
    const warehouse = flag('--warehouse')
    const adminRole = flag('--admin-role')
    if (plan.some((p) => p.kind === 'manager') && !warehouse) { console.error('Say which warehouse the manager belongs to: --warehouse <name or part of it>'); return 2 }
    if (plan.some((p) => p.kind === 'subAdmin') && !adminRole) { console.error('Say which existing admin role the franchise admin gets: --admin-role <role name> (roles are not edited by this tool)'); return 2 }
    try { assertDataChangesAllowed(config, { changesData: true, allowProduction }) } catch (err) { console.error(err.message); return 2 }
    const problems = validateConfig(config, process.env, { profile: 'web', personas: ['superAdmin'], hasSession })
    if (problems.length) { console.error(problems.join('\n')); return 2 }
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const confirm = makeConfirm({ rl, yes: argv.includes('--yes') })
    const rt = await openRuntime({ config, env: process.env, needPhone: false, sessionsDir: home.sessionsDir(), personas: ['superAdmin'] })
    try {
      if (!(await confirm(`Create ${plan.map((p) => p.kind).join(', ')} in ${config.city.name} on ${config.env.adminUrl}? Executives and managers cannot be deleted, only blocked.`))) { console.log('Nothing created.'); return 0 }
      const s = rt.sessions.superAdmin
      await s.ensureCity(config.city.name)
      const r = await runBootstrap(s, plan, { city: config.city.name, warehouse, adminRole, runId: `bootstrap-${Date.now().toString(36)}` })
      const envFile = home.envPath()
      mkdirSync(dirname(envFile), { recursive: true })
      writeFileSync(envFile, upsertEnv(existsSync(envFile) ? readFileSync(envFile, 'utf8') : '', r.env), { mode: 0o600 })
      const next = { ...config, personas: { ...config.personas }, executive: { ...config.executive }, manager: { ...config.manager } }
      if (r.env.ECOCREW_EXECUTIVE_MOBILE) next.executive.mobile = r.env.ECOCREW_EXECUTIVE_MOBILE
      if (r.env.ECOCREW_MANAGER_MOBILE) next.manager.mobile = r.env.ECOCREW_MANAGER_MOBILE
      if (r.env.ECOCREW_SUBADMIN_EMAIL) next.personas.subAdmin = { email: r.env.ECOCREW_SUBADMIN_EMAIL, role: adminRole }
      saveConfig(CONFIG_PATH, next)
      console.log(`Created: ${r.created.join(', ')}. Logins saved to ${envFile} and ${CONFIG_PATH} (passwords are not shown).`)
      return 0
    } finally { rl.close(); await rt.close() }
  }
  if (cmd === 'bug' && argv[1] === 'add') {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const lines = rl[Symbol.asyncIterator]()
    const ask = async (q, def) => {
      process.stdout.write(`${q}${def ? ` [${def}]` : ''}: `)
      const { value, done } = await lines.next()
      if (done) throw new Error('Input ended before the bug was complete; nothing saved')
      return value.trim() || def
    }
    const secrets = Object.entries(process.env).filter(([k]) => /^ECOCREW_.*(PASSWORD|OTP)$/.test(k)).map(([, v]) => v).filter(Boolean)
    const file = join(RUNS, 'manual-bugs.csv')
    try {
      mkdirSync(RUNS, { recursive: true })
      const row = await addManualBug({ ask, file, secrets })
      console.log(`${row.ID} saved to ${file}. Add the row to your bug sheet (same columns). Nothing was sent anywhere.`)
      return 0
    } catch (e) {
      if (!/^Input ended/.test(e.message)) throw e
      console.error(`\n${e.message}`)
      return 1
    } finally { rl.close() }
  }
  if (cmd === 'bug') {
    const flag = (f) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : null)
    const runId = flag('--from') ?? (existsSync(RUNS) ? readdirSync(RUNS).filter((n) => n.startsWith('run-')).sort().at(-1) : null)
    if (!runId || !existsSync(join(RUNS, runId, 'run_state.json'))) { console.error('No finished run found. Run a chain first, or pass --from <runId>.'); return 2 }
    const existingFile = flag('--existing')
    if (existingFile && !existsSync(existingFile)) { console.error(`No file ${existingFile}`); return 2 }
    const secrets = Object.entries(process.env).filter(([k]) => /^ECOCREW_.*(PASSWORD|OTP)$/.test(k)).map(([, v]) => v).filter(Boolean)
    const rows = buildBugRows({ state: loadState(join(RUNS, runId, 'run_state.json')), existing: existingFile ? parseCsv(readFileSync(existingFile, 'utf8')) : [], includeKnown: argv.includes('--include-known'), secrets })
    const out = join(RUNS, runId, 'bugs.csv')
    writeFileSync(out, toCsv(rows))
    console.log(`${rows.length} bug row(s) written to ${out}. Nothing was sent anywhere: show the rows to the tester and ask before adding them to a spreadsheet.`)
    return 0
  }
  if (cmd === 'scrub-runs') {
    const secrets = Object.entries(process.env).filter(([k]) => /^ECOCREW_.*(PASSWORD|OTP)$/.test(k)).map(([, v]) => v).filter(Boolean)
    if (!secrets.length) { console.error('No ECOCREW_*_PASSWORD or *_OTP values are set, so there is nothing to look for (load your .env first)'); return 2 }
    const r = scrubDirectory(RUNS, secrets)
    console.log(`Removed your passwords and codes from ${r.changed} file(s) under the runs folder. New runs are scrubbed automatically.`)
    return 0
  }
  if (cmd === 'feedback') {
    const runId = argv[1]
    if (!runId) { console.error('Usage: ecocrew feedback <runId>  (put your agent_feedback.json in runs/<runId>/ first)'); return 2 }
    const runDir = join(RUNS, runId)
    if (!existsSync(runDir)) { console.error(`No run folder ${runDir}`); return 2 }
    const secrets = Object.entries(process.env).filter(([k]) => /^ECOCREW_.*(PASSWORD|OTP)$/.test(k)).map(([, v]) => v).filter(Boolean)
    const failed = loadState(join(runDir, 'run_state.json')).steps.some((s) => s.status === 'fail')
    try {
      const out = join(home.feedbackDir(), runId)
      const res = bundleFeedback({ runDir, outDir: out, secrets, failed })
      console.log(`Bundle written to ${out}: ${res.files.join(', ')}. Send that folder to the maintainers.`)
      return 0
    } catch (err) {
      console.error(err.message)
      return 1
    }
  }
  if (cmd === 'check') {
    const json = argv.includes('--json')
    let scope
    try { scope = checkScope(argv, { isWebFlow, orderFlows: ORDER_FLOWS }) } catch (err) { console.error(err.message); return 2 }
    // the checks named (a module, --id, --tag) and the values given for them (--set, --inputs), exactly as `test` would take them
    let picked = null
    let given = { values: {} }
    if (scope.kind === 'checks') {
      try { ({ picked } = selectForTest(loadAll(), argv)) } catch (err) { console.error(err.message); return 2 }
      given = prepareRunInputs({ argv, declared: mergeInputs(picked), config, runsDir: RUNS })
      if (given.errors.length) { console.error(`Check the inputs:\n${given.errors.map((e) => `  - ${e}`).join('\n')}`); return 2 }
      config = given.config
    }
    // Web Admin only unless what was named needs the phone (an order, a phone check) or --profile says otherwise
    const needsPhone = scope.kind === 'order' || (picked ?? []).some((c) => c.needs?.phone?.length)
    let profile
    try { profile = chooseProfile({ argv, needsPhone }) } catch (err) { console.error(err.message); return 2 }
    const setup = await doctor({ exec: realExec, config, env: process.env, profile, hasSession })
    const gate = picked ? checkRequirements({ chains: picked, config, env: process.env, hasSession, inputs: given.values }) : null
    let preflight = null
    let preflightNote = null
    if (scope.kind === 'order' && scope.flow === 'b2b') preflightNote = 'the business, the executive and open B2B orders are checked in the first steps of "ecocrew order b2b"'
    else if (scope.kind === 'order' && argv.includes('--no-live')) preflightNote = 'not looked at (--no-live)'
    else if (scope.kind === 'order' && setup.some((c) => !c.ok)) preflightNote = 'not looked at until the setup above is fixed (it opens the admin and reads the phone)'
    else if (scope.kind === 'order') {
      // read-only: the admin lists and the User App screen, for an open order, the city, the warehouse and the slot limit
      let rt
      try {
        rt = await openRuntime({ config, env: process.env, sessionsDir: home.sessionsDir() })
        for (const s of Object.values(rt.sessions)) { await s.goto('/dashboard'); await s.ensureCity(config.city.name) }
        preflight = await runPreflight({ config, sessions: rt.sessions, maestro: rt.maestro })
      } catch (err) { preflightNote = `could not look (${String(err?.message ?? err).split('\n')[0]})` } finally { await rt?.close() }
    }
    // the next command keeps the values the tester gave, so "Ready. Next:" can be pasted as it is
    const keep = argv.flatMap((a, i) => (['--set', '--inputs', '--url', '--env', '--city'].includes(a) && argv[i + 1] ? [a, argv[i + 1]] : []))
    const next = [runCommandFor(scope, argv), ...keep].join(' ')
    const report = buildCheckReport({ scope, profile, setup, env: envSummary(process.env, { file: envFile, profile }), gate, preflight, preflightNote, next, missingCore: missingCoreVars(config, process.env), envPath: home.envPath() })
    console.log(json ? JSON.stringify(report, null, 2) : formatCheck(report))
    return report.ok ? 0 : 1
  }
  console.error(USAGE)
  return 2
}

process.exit(await main(process.argv.slice(2)))

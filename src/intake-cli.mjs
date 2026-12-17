/**
 * The `ecocrew intake` command: picks the checks (a module or flow like `test` does, or --module / --tag / --id), merges the inputs
 * they declare, offers the admin's live choices (read-only, as the Super Admin) and saves the answers as runs/<runId>/inputs.json.
 * In a terminal it asks one question at a time; without one (an agent) it prints the questions as JSON and saves once answered with
 * --set id=value (or --defaults to keep every default).
 */
import { join } from 'node:path'
import { mergeInputs } from './inputs/declare.mjs'
import { INPUT_KINDS } from './inputs/kinds.mjs'
import { readLiveChoices, choiceKey, applyNotFilter } from './inputs/choices.mjs'
import { parseSetArgs, loadInputs, checkGiven, inputsRecord, saveInputs } from './inputs/store.mjs'
import { runIntake, questionsJson, checkAnswer, askable, runCommand, withDefaults } from './intake.mjs'
import { selectChains } from './chains/cli.mjs'
import { isWebFlow, chainsForFlow } from './chains/flows.mjs'

export const INTAKE_USAGE = 'Usage: ecocrew intake <module|all> | --module <m> | --tag <t> | --id <chain>  [--set id=value ...] [--inputs <runId>] [--defaults] [--no-live] [--run]'

const valueOf = (argv, flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] ?? null : null)

/** The chains intake asks for, and the words that select the same chains for the run. Throws a plain message. */
export function pickForIntake(chains, argv) {
  const first = argv[1]
  if (first && !first.startsWith('-')) {
    if (!isWebFlow(first)) throw new Error(`Unknown module "${first}". ${INTAKE_USAGE}`)
    const opts = { withPhone: argv.includes('--with-phone'), withChanges: argv.includes('--with-changes') }
    const flags = [opts.withPhone ? '--with-phone' : null, opts.withChanges ? '--with-changes' : null].filter(Boolean)
    return { picked: chainsForFlow(chains, first, opts), selection: ['test', first, ...flags] }
  }
  const sel = { module: valueOf(argv, '--module'), tag: valueOf(argv, '--tag'), id: valueOf(argv, '--id') }
  if (!sel.module && !sel.tag && !sel.id) throw new Error(`Say which checks: ${INTAKE_USAGE}`)
  const flag = sel.tag ? ['--tag', sel.tag] : sel.id ? ['--id', sel.id] : ['--module', sel.module]
  return { picked: selectChains(chains, sel), selection: ['chains', 'run', ...flag] }
}

/** A choices reader that reads each source once per city; with no session every input is typed. */
export function makeChoicesFor({ session, config }) {
  const cache = new Map()
  return async (input, answers) => {
    if (!session || !INPUT_KINDS[input.kind]?.live) return { choices: [], failed: null }
    const city = input.kind === 'city' ? null : answers.city ?? config.city?.name ?? null
    const key = `${choiceKey(input, INPUT_KINDS)}@${city ?? ''}`
    if (!cache.has(key)) cache.set(key, readLiveChoices(session, [input], INPUT_KINDS, { city }).then((r) => ({ choices: r.choices[input.id] ?? [], failed: r.failed[input.id] ?? null })))
    return cache.get(key)
  }
}

/**
 * Runs the command. deps: { chains, config, runsDir, newRunId(), openSession() -> { session, close } | throws, isTTY, ask(text),
 * log, out(text) for JSON, rerun(argv) for --run }. Returns the exit code: 0 saved (or questions printed), 2 a wrong selection or
 * value, 3 a needed value is still missing (no terminal).
 */
export async function intakeCommand(argv, deps) {
  const { chains, config, runsDir, log, out } = deps
  let picked, selection, declared, given
  try {
    ;({ picked, selection } = pickForIntake(chains, argv))
    declared = mergeInputs(picked)
    given = { ...(argv.includes('--inputs') ? loadInputs(valueOf(argv, '--inputs'), runsDir) : {}), ...parseSetArgs(argv) }
  } catch (err) { log(err.message); return 2 }
  if (!declared.length) {
    log(`These ${picked.length} check${picked.length === 1 ? '' : 's'} take no inputs: run them with "ecocrew ${selection.join(' ')}".`)
    return 0
  }
  let live = { session: null, close: async () => {} }
  if (!argv.includes('--no-live') && declared.some((d) => INPUT_KINDS[d.kind]?.live)) {
    try { live = await deps.openSession() } catch (err) { log(`Could not read the admin's lists (${String(err?.message ?? err).split('\n')[0]}): type the values instead.`) }
  }
  try {
    const choicesFor = makeChoicesFor({ session: live.session, config })
    // given values in the declared order, so a choice number is read against the same list the questions showed
    const values = {}
    const errors = []
    const unknown = Object.keys(given).filter((id) => !declared.some((d) => d.id === id))
    if (unknown.length) errors.push(...checkGiven(declared, Object.fromEntries(unknown.map((id) => [id, given[id]]))).errors)
    for (const d of declared) {
      if (!Object.hasOwn(given, d.id)) continue
      const { choices } = await choicesFor(d, values)
      const known = withDefaults(declared.filter((x) => !Object.hasOwn(given, x.id) || Object.hasOwn(values, x.id)), values, config)
      const got = checkAnswer(d, given[d.id], { choices: applyNotFilter(choices, d, known), answers: known })
      if (got.error) errors.push(`${d.id}: ${got.error}`)
      else values[d.id] = got.value
    }
    if (errors.length) { log(errors.map((e) => `  - ${e}`).join('\n')); return 2 }

    let answers = values
    if (deps.isTTY) {
      log(`${picked.length} check${picked.length === 1 ? '' : 's'}: ${picked.map((c) => c.id).join(', ')}\nPress Enter to keep a default.`)
      ;({ values: answers } = await runIntake({ declared, given: values, config, ask: deps.ask, choicesFor, log }))
    } else {
      const choices = {}
      const failed = {}
      for (const d of askable(declared)) {
        if (Object.hasOwn(values, d.id)) continue
        const r = await choicesFor(d, values)
        choices[d.id] = r.choices
        if (r.failed) failed[d.id] = r.failed
      }
      const q = questionsJson({ declared, given: values, config, choices, failed })
      const answered = argv.includes('--set') || argv.includes('--inputs') || argv.includes('--defaults')
      if (!answered || q.missing.length) {
        out(JSON.stringify({ ...q, next: `ask the tester, then run: ecocrew intake ${argv.slice(1).filter((a) => a !== '--run').join(' ')} --set <id>=<value or pick number> ... (add --defaults to keep every other default)` }, null, 2))
        return q.missing.length && answered ? 3 : 0
      }
    }
    const runId = deps.newRunId()
    const path = saveInputs(join(runsDir, runId), inputsRecord({ runId, chains: picked.map((c) => c.id), given: answers, declared }))
    const cmd = runCommand(selection, runId)
    log(`Saved inputs: ${path}\nRun them with: ${cmd}`)
    if (!deps.isTTY) out(JSON.stringify({ saved: path, runId, run: cmd }))
    if (argv.includes('--run')) {
      await live.close()
      live = { close: async () => {} }
      return deps.rerun([...selection, '--inputs', runId])
    }
    return 0
  } catch (err) {
    log(err.message)
    return 2
  } finally {
    await live.close()
  }
}

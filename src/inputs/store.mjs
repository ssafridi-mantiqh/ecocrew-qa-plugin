/**
 * A run's inputs: given with --set id=value or --inputs <runId|file>, checked against what the chosen chains declare, and saved as
 * runs/<runId>/inputs.json so the run can be repeated with exactly the same values (`--inputs <that runId>`).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkValue, displayValue } from './kinds.mjs'

export const INPUTS_FILE = 'inputs.json'

/** Every `--set id=value` in argv, as { id: value }. A later --set for the same id wins. Throws on a malformed one. */
export function parseSetArgs(argv) {
  const out = {}
  argv.forEach((a, i) => {
    if (a !== '--set') return
    const pair = argv[i + 1]
    const m = /^([A-Za-z]\w*)=(.*)$/s.exec(pair ?? '')
    if (!m) throw new Error(`--set needs id=value (for example --set city=Pune), got "${pair ?? ''}"`)
    out[m[1]] = m[2]
  })
  return out
}

/** Where --inputs points: a run id under the runs folder, or a path to an inputs.json. */
export function inputsPath(ref, runsDir) {
  if (!ref) return null
  if (existsSync(ref) && ref.endsWith('.json')) return ref
  return join(runsDir, ref, INPUTS_FILE)
}

/** The values saved in an inputs.json, as { id: value }. Throws naming the file when it is missing or unreadable. */
export function loadInputs(ref, runsDir) {
  const path = inputsPath(ref, runsDir)
  if (!existsSync(path)) throw new Error(`No saved inputs at ${path}: run ecocrew intake first, or give a run id that has an ${INPUTS_FILE}`)
  let saved
  try { saved = JSON.parse(readFileSync(path, 'utf8')) } catch (err) { throw new Error(`${path} is not readable JSON: ${err.message}`) }
  return Object.fromEntries(Object.entries(saved?.inputs ?? {}).map(([id, e]) => [id, e?.value]))
}

/**
 * Given values checked against the declared inputs: each must be declared by one of the chosen chains (when `strictIds`, as for
 * --set), match its kind, and respect `filter: { not: <id> }`. Returns { values, errors }; values hold the checked (normalised) values.
 */
export function checkGiven(declared, given, { strictIds = true } = {}) {
  const byId = new Map(declared.map((d) => [d.id, d]))
  const values = {}
  const errors = []
  for (const [id, raw] of Object.entries(given ?? {})) {
    const d = byId.get(id)
    if (!d) {
      if (strictIds) errors.push(`--set ${id}: none of these checks takes "${id}" (they take: ${[...byId.keys()].join(', ') || 'no inputs'})`)
      continue
    }
    const got = checkValue(d.kind, raw)
    if (got.error) errors.push(`${id}: ${got.error}`)
    else values[id] = got.value
  }
  for (const d of declared) {
    const not = d.filter?.not
    if (not && values[d.id] !== undefined && values[not] !== undefined && String(values[d.id]).toLowerCase() === String(values[not]).toLowerCase()) errors.push(`${d.id} must differ from ${not} (both are "${values[d.id]}")`)
  }
  return { values, errors }
}

/**
 * The record saved as inputs.json: what was given, then what each placeholder actually took at run time (a default the live admin
 * answered, for example). Values are kept as typed so a repeat run is exact; the folder is the tester's own and git-ignored.
 */
export function inputsRecord({ runId, chains = [], given = {}, used = {}, declared = [] }) {
  const kindOf = new Map(declared.map((d) => [d.id, d.kind]))
  const inputs = {}
  for (const [id, value] of Object.entries(given)) inputs[id] = { kind: kindOf.get(id) ?? null, value, source: 'given for this run' }
  for (const [id, e] of Object.entries(used)) if (!inputs[id]) inputs[id] = { kind: e.kind ?? kindOf.get(id) ?? null, value: e.value, source: e.source }
  return { runId, savedAt: new Date().toISOString(), chains, inputs }
}

export function saveInputs(runDir, record) {
  mkdirSync(runDir, { recursive: true })
  const path = join(runDir, INPUTS_FILE)
  writeFileSync(path, JSON.stringify(record, null, 2))
  return path
}

/** "city=Pune, executive=xxxxxx1234" for a report line or a bug's steps; mobiles masked. */
export function inputsLine(inputs) {
  return Object.entries(inputs ?? {}).map(([id, e]) => `${id}=${displayValue(e.kind, e.value)}`).join(', ')
}

/**
 * The inputs of a test run, from --inputs <runId|file> and --set id=value (a --set wins). Returns { values, config, runId, errors }:
 * a given city also becomes the run's city.name (so every admin step is switched to it), and runId is the intake's own run id when its
 * folder has inputs but no run yet, so the run's files land beside its inputs.
 */
export function prepareRunInputs({ argv, declared, config, runsDir }) {
  const errors = []
  let fromFile = {}
  let set = {}
  const ref = argv.includes('--inputs') ? argv[argv.indexOf('--inputs') + 1] : null
  if (argv.includes('--inputs') && (!ref || ref.startsWith('--'))) errors.push('--inputs needs a run id from ecocrew intake, or a path to an inputs.json')
  else if (ref) try { fromFile = loadInputs(ref, runsDir) } catch (err) { errors.push(err.message) }
  try { set = parseSetArgs(argv) } catch (err) { errors.push(err.message) }
  const a = checkGiven(declared, fromFile, { strictIds: false })
  const b = checkGiven(declared, set, { strictIds: true })
  const values = { ...a.values, ...b.values }
  errors.push(...a.errors, ...b.errors)
  // --set may change one side of a "must differ" pair that --inputs gave: check the merged values once more
  if (!errors.length) errors.push(...checkGiven(declared, values, { strictIds: false }).errors)
  let out = config
  if (values.city !== undefined) out = { ...config, city: { ...config.city, name: values.city } }
  if (values.comparisonCity !== undefined) out = { ...out, city: { ...out.city, comparisonName: values.comparisonCity } }
  const runId = ref && /^run-[\w-]+$/.test(ref) && existsSync(join(runsDir, ref, INPUTS_FILE)) && !existsSync(join(runsDir, ref, 'run_state.json')) ? ref : null
  return { values, config: out, runId, errors: [...new Set(errors)] }
}

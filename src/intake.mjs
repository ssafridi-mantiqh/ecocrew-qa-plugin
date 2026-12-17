/**
 * `ecocrew intake`: asks the inputs the chosen checks declare, one question at a time, offering what the admin lists now (cities,
 * groups, roles, executives, orders) as numbered choices. Pure here: the asker and the live reader are passed in, so the questions,
 * the answer checks and the JSON an agent reads are tested without a terminal or a browser.
 */
import { checkValue, displayValue, INPUT_KINDS } from './inputs/kinds.mjs'
import { describeDefault, offlineDefault, isNamedDefault } from './inputs/declare.mjs'
import { applyNotFilter } from './inputs/choices.mjs'

const MAX_TRIES = 3
const SHOWN_CHOICES = 20

/** Inputs the tester is asked: `ask: false` ones keep their default unless given with --set. */
export const askable = (declared) => declared.filter((d) => d.ask !== false)

/** True when an input can be left empty: a literal default, a config value, or a named default the run resolves live. */
export function hasDefault(input, config) {
  if (input.default === undefined) return false
  if (isNamedDefault(input.default)) return true
  return offlineDefault(input, config) !== null
}

/** The answers so far plus the defaults already known (config or literal): what a "must differ" filter compares with. */
export function withDefaults(declared, values, config) {
  const out = {}
  for (const d of declared) { const v = offlineDefault(d, config); if (v !== null) out[d.id] = v }
  return { ...out, ...values }
}

/** The question as printed in a terminal: the text, the choices numbered, and what Enter keeps. */
export function formatQuestion(input, { choices = [], config = {}, failed = null } = {}) {
  const lines = [input.question]
  if (choices.length) {
    choices.slice(0, SHOWN_CHOICES).forEach((c, i) => lines.push(`  ${i + 1}) ${c.label}`))
    if (choices.length > SHOWN_CHOICES) lines.push(`  ... ${choices.length - SHOWN_CHOICES} more: type the name to pick one of those`)
  } else if (failed) lines.push(`  (could not read the admin's list: ${failed}; type the value)`)
  const now = offlineDefault(input, config)
  const keep = now !== null ? displayValue(input.kind, now) : describeDefault(input)
  lines.push(keep ? `  Enter keeps: ${keep}` : '  (needed: no default)')
  return lines.join('\n')
}

/**
 * One typed answer checked. A number within the listed choices picks that choice (unless it is itself one of the values, as an order id
 * might be); anything else is checked against the kind and, for strict kinds, against the choices.
 */
export function checkAnswer(input, raw, { choices = [], answers = {} } = {}) {
  const t = String(raw ?? '').trim()
  const n = /^\d+$/.test(t) ? Number(t) : 0
  const isValue = choices.some((c) => String(c.value) === t)
  const value = n >= 1 && n <= choices.length && !isValue ? choices[n - 1].value : t
  const got = checkValue(input.kind, value, choices)
  if (got.error) return got
  const not = input.filter?.not
  if (not && answers[not] !== undefined && String(answers[not]).toLowerCase() === String(got.value).toLowerCase()) return { error: `pick a different one from ${not} (${answers[not]})` }
  return got
}

/**
 * Asks each askable input not already given. `ask(text)` returns the typed line; `choicesFor(input, answers)` the live choices (or
 * { choices, failed }). Returns { values, kept } where values are the answers (given ones included) and kept the inputs left on their
 * default. Throws after three wrong answers to one question, naming it.
 */
export async function runIntake({ declared, given = {}, config = {}, ask, choicesFor = async () => [], log = () => {} }) {
  const values = { ...given }
  const kept = []
  for (const input of askable(declared)) {
    if (Object.hasOwn(values, input.id)) continue
    const read = await choicesFor(input, values)
    const listed = Array.isArray(read) ? read : read?.choices ?? []
    const known = withDefaults(declared, values, config)
    const choices = applyNotFilter(listed, input, known)
    const text = formatQuestion(input, { choices, config, failed: Array.isArray(read) ? null : read?.failed })
    let done = false
    for (let tries = 0; tries < MAX_TRIES && !done; tries++) {
      const raw = String((await ask(tries ? '' : text)) ?? '').trim()
      if (!raw) {
        if (hasDefault(input, config)) { kept.push(input.id); done = true; break }
        log(`  "${input.id}" has no default: type a value`)
        continue
      }
      const got = checkAnswer(input, raw, { choices, answers: known })
      if (got.error) { log(`  ${got.error}`); continue }
      values[input.id] = got.value
      done = true
    }
    if (!done) throw new Error(`No valid answer for "${input.id}" after ${MAX_TRIES} tries: run ecocrew intake again, or pass --set ${input.id}=<value>`)
  }
  return { values, kept }
}

/**
 * What an agent reads when there is no terminal: each askable input not yet given, with its kind, question, default and live choices,
 * and which are still needed. The agent asks the tester and runs the same intake again with --set id=value for each answer.
 */
export function questionsJson({ declared, given = {}, config = {}, choices = {}, failed = {} }) {
  const open = askable(declared).filter((d) => !Object.hasOwn(given, d.id))
  const known = withDefaults(declared, given, config)
  return {
    questions: open.map((d) => ({
      id: d.id,
      kind: d.kind,
      question: d.question,
      about: INPUT_KINDS[d.kind]?.about ?? null,
      default: (() => { const now = offlineDefault(d, config); return now !== null ? displayValue(d.kind, now) : describeDefault(d) })(),
      needed: !hasDefault(d, config),
      // pick: the number to answer with (--set id=<pick>); a masked kind shows no raw value, only its label
      choices: applyNotFilter(choices[d.id] ?? [], d, known).map((c, i) => ({ pick: i + 1, ...(INPUT_KINDS[d.kind]?.masked ? {} : { value: c.value }), label: c.label })),
      ...(failed[d.id] ? { choicesError: failed[d.id] } : {}),
      ...(d.filter?.not ? { differentFrom: d.filter.not } : {}),
      chains: d.chains ?? []
    })),
    missing: open.filter((d) => !hasDefault(d, config)).map((d) => d.id)
  }
}

/** The command that runs the same checks with these saved inputs. */
export function runCommand(selection, runId) {
  return `ecocrew ${selection.join(' ')} --inputs ${runId}`
}

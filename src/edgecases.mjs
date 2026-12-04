/**
 * Edge cases a tester teaches the plugin: ecocrew.edgecases.yaml lists extra read-only checks that run
 * right after a named step of the b2c or b2b order flow. The checks come from a small fixed vocabulary;
 * nothing in the file is executed as code.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import YAML from 'yaml'
import { STATUS } from './parsers.mjs'
import { runMaestroFlow } from './maestro.mjs'
import { buildBugRows } from './bug-report.mjs'

export const DEFAULT_FILE = 'ecocrew.edgecases.yaml'
export const FLOWS = ['b2c', 'b2b']

/** The apps a ui-text-visible case can look at (SIT builds). */
export const APP_IDS = Object.freeze({ user: 'com.ecocrew.app.sit', pickup: 'com.ecocrew.pickup.sit', warehouse: 'com.ecocrew.warehouse.sit' })

/** The whole check vocabulary: the extra keys each check needs, and a plain-words hint for the tester. */
export const CHECKS = Object.freeze({
  'admin-stage-is': { params: ['stage'], hint: 'the order stage the admin shows (b2c: placed, assigned, arrived, closed, reached, unloaded or the exact admin wording; b2b: placed, assigned, closed, un_loaded, cancelled)' },
  'admin-amount-equals': { params: ['value'], hint: 'the "Amount received" in rupees (a number)' },
  'admin-payment-mode-is': { params: ['mode'], hint: 'the payment mode the admin shows (Cash, UPI, Donation)' },
  'ui-text-visible': { params: ['app', 'text'], hint: 'text that must be on the phone screen right now (needs a phone): app is user, pickup or warehouse' },
  'note-only': { params: [], hint: 'only record what you expect; it is reported as NOT TESTED' }
})

const BASE_KEYS = ['id', 'flow', 'after', 'title', 'expect', 'check']
const STAGE_ALIASES = { placed: STATUS.PLACED, assigned: STATUS.ASSIGNED, arrived: STATUS.ARRIVED, closed: STATUS.CLOSED, reached: STATUS.REACHED, unloaded: STATUS.UNLOADED }
const norm = (t) => String(t ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
const isText = (v) => typeof v === 'string' && v.trim() !== ''

/** Problems (plain sentences) with a list of cases. `stepIds` = {b2c: [...], b2b: [...]} (optional) also checks `after`. */
export function validateEdgeCases(list, { stepIds = null } = {}) {
  if (!Array.isArray(list)) return ['the file must be a list of cases (each starting with "- id: ...")']
  const errors = []
  const seen = new Set()
  list.forEach((c, i) => {
    const at = `case ${i + 1}${isText(c?.id) ? ` (${c.id})` : ''}`
    if (!c || typeof c !== 'object' || Array.isArray(c)) { errors.push(`${at}: must be a set of "key: value" lines`); return }
    if (!isText(c.id) || !/^[a-z0-9][a-z0-9-]*$/.test(c.id)) errors.push(`${at}: id must be lowercase words joined by dashes (for example: assigned-shows-name)`)
    else if (seen.has(c.id)) errors.push(`${at}: id "${c.id}" is used twice`)
    else seen.add(c.id)
    if (!FLOWS.includes(c.flow)) errors.push(`${at}: flow must be ${FLOWS.join(' or ')} (got ${JSON.stringify(c.flow)})`)
    if (!isText(c.after)) errors.push(`${at}: after must name the step this case runs after`)
    else if (stepIds?.[c.flow] && !stepIds[c.flow].includes(c.after)) errors.push(`${at}: after "${c.after}" is not a ${c.flow} step. Steps: ${stepIds[c.flow].join(', ')}`)
    if (!isText(c.title)) errors.push(`${at}: title is missing`)
    if (!isText(c.expect)) errors.push(`${at}: expect is missing (say in plain words what should be true)`)
    const check = CHECKS[c.check]
    if (!check) { errors.push(`${at}: check must be one of ${Object.keys(CHECKS).join(', ')} (got ${JSON.stringify(c.check)})`); return }
    for (const p of check.params) if (c[p] === undefined || c[p] === null || String(c[p]).trim() === '') errors.push(`${at}: check ${c.check} needs "${p}"`)
    const allowed = [...BASE_KEYS, ...check.params]
    for (const k of Object.keys(c)) if (!allowed.includes(k)) errors.push(`${at}: "${k}" is not used by check ${c.check} (allowed: ${allowed.join(', ')})`)
    if (c.check === 'admin-amount-equals' && c.value !== undefined && !Number.isFinite(Number(c.value))) errors.push(`${at}: value must be a number`)
    if (c.check === 'ui-text-visible' && c.app !== undefined && !APP_IDS[c.app]) errors.push(`${at}: app must be ${Object.keys(APP_IDS).join(', ')}`)
  })
  return errors
}

/** Parses the file text; throws one Error listing every problem. An empty file is no cases. */
export function parseEdgeCases(text, { stepIds = null, source = DEFAULT_FILE } = {}) {
  let doc
  try { doc = YAML.parse(text) } catch (err) { throw new Error(`${source} is not valid YAML: ${String(err.message).split('\n')[0]}`) }
  const list = doc ?? []
  const errors = validateEdgeCases(list, { stepIds })
  if (errors.length) throw new Error(`${source} has problems:\n${errors.map((e) => `  - ${e}`).join('\n')}`)
  return list
}

/** Where the file is: config edgeCases.file (default ecocrew.edgecases.yaml), relative to baseDir. */
export function edgeCasesPath(config, baseDir = process.cwd()) {
  const file = config?.edgeCases?.file || DEFAULT_FILE
  return isAbsolute(file) ? file : resolve(baseDir, file)
}

/** Loads and validates the file; [] when it does not exist. */
export function loadEdgeCases(path, opts = {}) {
  if (!existsSync(path)) return []
  return parseEdgeCases(readFileSync(path, 'utf8'), { ...opts, source: path })
}

const stageWanted = (flow, wanted) => (flow === 'b2c' ? STAGE_ALIASES[norm(wanted)] ?? String(wanted) : norm(wanted).replace(/ /g, '_'))
const sameStage = (flow, seen, wanted) => norm(seen) === norm(stageWanted(flow, wanted)) || (flow === 'b2b' && norm(seen).replace(/_/g, ' ') === norm(wanted).replace(/_/g, ' '))

/** Default readers: the admin helpers the main flows already use. Loaded on demand, read-only. */
export const defaultReaders = {
  async b2cStage(ctx) {
    const { readListStatus } = await import('./admin/checks.mjs')
    const sup = ctx.sessions.superAdmin
    const mobile = ctx.config.customer.mobile
    return (await readListStatus(sup, { kind: 'Ongoing', mobile, slot: ctx.config.run.slot })) ?? (await readListStatus(sup, { kind: 'Completed', mobile }))
  },
  async b2cOrder(ctx) {
    const { readOcc } = await import('./admin/checks.mjs')
    const { orderId, slotId } = ctx.state.values
    if (!orderId || !slotId) return null
    return readOcc(ctx.sessions.superAdmin, { orderId, slotId })
  },
  async b2bOrder(ctx) {
    const { findB2bOrders } = await import('./admin/b2b-order.mjs')
    const [newest] = await findB2bOrders(ctx.sessions.superAdmin, { mobile: ctx.config.customer.mobile, city: ctx.config.city.name, business: ctx.state.values.businessName ?? null })
    return newest ?? null
  },
  runMaestro: runMaestroFlow
}

/** The generated Maestro flow for ui-text-visible: attach to the running app and look; it never launches or taps. */
export function textFlowYaml(app, text) {
  return `appId: ${APP_IDS[app]}\n---\n- assertVisible: ${JSON.stringify(String(text))}\n`
}

const unmet = (c, actual) => new Error(`Edge case ${c.id} failed. Expected: ${c.expect} | Actual: ${actual}`)
const notTested = (c, why) => ({ label: 'NOT TESTED', detail: `Edge case ${c.id}: ${why}. Tester expects: ${c.expect}` })

async function runCheck(c, ctx, readers) {
  if (c.check === 'note-only') return { label: 'NOT TESTED', detail: `Edge case ${c.id} (note only). Tester expects: ${c.expect}` }
  if (c.check === 'ui-text-visible') {
    if (!ctx.maestro) return notTested(c, 'no phone in this run')
    const dir = join(ctx.runDir, 'edgecases')
    mkdirSync(dir, { recursive: true })
    const flow = join(dir, `${c.id}.yaml`)
    writeFileSync(flow, textFlowYaml(c.app, c.text))
    const r = await readers.runMaestro({ maestroBin: ctx.maestro.bin, device: ctx.maestro.device, flow, debugDir: join(dir, c.id), exec: ctx.exec, secrets: ctx.secrets ?? [] })
    if (!r.passed) throw unmet(c, `"${c.text}" is not visible in the ${c.app} app (${r.failedStep ?? 'flow stopped'})`)
    return { label: 'VERIFIED', detail: `Edge case ${c.id}: "${c.text}" is visible in the ${c.app} app`, evidence: [r.debugDir] }
  }
  if (c.check === 'admin-stage-is') {
    const seen = c.flow === 'b2c' ? await readers.b2cStage(ctx) : (await readers.b2bOrder(ctx))?.stage
    if (!seen) return notTested(c, 'the order is not in the admin lists yet')
    if (!sameStage(c.flow, seen, c.stage)) throw unmet(c, `the admin shows "${seen}", not "${c.stage}"`)
    return { label: 'VERIFIED', detail: `Edge case ${c.id}: the admin shows "${seen}"` }
  }
  // amount and payment mode: b2c reads the order page, b2b reads the order the admin API returns
  const order = c.flow === 'b2c' ? await readers.b2cOrder(ctx) : await readers.b2bOrder(ctx)
  if (!order) return notTested(c, `the order is not known yet at this point; put the case after a step that has found it`)
  if (c.check === 'admin-amount-equals') {
    const amount = Number(order.amountReceived)
    if (!Number.isFinite(amount) || Math.abs(amount - Number(c.value)) > 0.01) throw unmet(c, `the amount received is ${order.amountReceived}, not ${c.value}`)
    return { label: 'VERIFIED', detail: `Edge case ${c.id}: amount received is ${amount}` }
  }
  const mode = order.paymentMode
  if (norm(mode) !== norm(c.mode)) throw unmet(c, `the payment mode is "${mode}", not "${c.mode}"`)
  return { label: 'VERIFIED', detail: `Edge case ${c.id}: payment mode is "${mode}"` }
}

/** One orchestrator step per case of this flow, in file order, read-only. Step id: edgecase:<flow>:<id>. */
export function edgeCaseSteps(flow, edgeCases, readers = defaultReaders) {
  return (edgeCases ?? []).filter((c) => c.flow === flow).map((c) => ({
    id: `edgecase:${flow}:${c.id}`,
    title: `Edge case: ${c.title}`,
    after: c.after,
    mutates: false,
    usesAdmin: c.check.startsWith('admin-'),
    run: (ctx) => runCheck(c, ctx, readers)
  }))
}

/**
 * `steps` with the flow's edge cases inserted right after the step each one names.
 * No file, no change. A bad file throws one message listing every problem (a case naming a step
 * that is not in `steps` is one of them).
 */
export function withEdgeCases(steps, flow, config, { baseDir = process.cwd(), readers = defaultReaders } = {}) {
  const path = edgeCasesPath(config, baseDir)
  const cases = loadEdgeCases(path, { stepIds: { [flow]: steps.map((s) => s.id) } }).filter((c) => c.flow === flow)
  if (!cases.length) return steps
  const extra = edgeCaseSteps(flow, cases, readers)
  const out = []
  for (const s of steps) {
    out.push(s)
    for (const e of extra) if (e.after === s.id) out.push(e)
  }
  return out
}

/** Adds the keys a check needs to a new entry from the tester's answers; throws the validation message. */
export function buildEntry(answers, { stepIds = null } = {}) {
  const check = CHECKS[answers.check]
  const entry = Object.fromEntries(BASE_KEYS.map((k) => [k, typeof answers[k] === 'string' ? answers[k].trim() : answers[k]]))
  for (const p of check?.params ?? []) entry[p] = typeof answers[p] === 'string' ? answers[p].trim() : answers[p]
  if (entry.value !== undefined && entry.value !== '' && Number.isFinite(Number(entry.value))) entry.value = Number(entry.value)
  const errors = validateEdgeCases([entry], { stepIds })
  if (errors.length) throw new Error(errors.join('; '))
  return entry
}

/** Appends one entry to the file (created with a short header when missing). The file must be a plain list. */
export function appendEdgeCase(path, entry, { stepIds = null } = {}) {
  const existing = existsSync(path) ? readFileSync(path, 'utf8') : ''
  const cases = parseEdgeCases(existing, { stepIds, source: path })
  if (cases.some((c) => c.id === entry.id)) throw new Error(`A case with id "${entry.id}" is already in ${path}`)
  if (/^\s*\[\s*\]\s*$/m.test(existing)) throw new Error(`${path} holds "[]": delete that line, then add again`)
  const header = existing.trim() ? '' : '# Edge cases the tester knows. Each runs after the step named in "after". See examples/ecocrew.edgecases.example.yaml.\n'
  const body = YAML.stringify([entry], { lineWidth: 0 })
  const sep = existing && !existing.endsWith('\n') ? '\n' : ''
  writeFileSync(path, `${existing}${sep}${header}${body}`)
}

/** The cases as short lines for `edgecase list`. */
export function formatEdgeCaseList(cases) {
  if (!cases.length) return 'No edge cases yet. Add one with: ecocrew-qa edgecase add'
  return cases.map((c) => `${c.id}  [${c.flow} after ${c.after}]  ${c.check}${CHECKS[c.check].params.map((p) => ` ${p}=${JSON.stringify(c[p])}`).join('')}\n    ${c.title}: ${c.expect}`).join('\n')
}

const slug = (t) => norm(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)

/**
 * Candidate cases from a finished run, for the tester to accept: failed and known steps (as in the bug sheet),
 * steps that were only OBSERVED, and skipped steps. Every candidate is note-only until the tester picks a real check.
 * Steps already covered by a case with the same id are left out.
 */
export function suggestEdgeCases({ state, existing = [], secrets = [], stepIds = null }) {
  const ids = (state.steps ?? []).map((s) => s.id)
  const hits = (f) => ids.filter((id) => stepIds?.[f]?.includes(id)).length
  const flow = hits('b2b') > hits('b2c') ? 'b2b' : 'b2c'
  // a case can only run after a step of an order flow: a chain run has none to name
  const known = (s) => !stepIds || stepIds[flow].includes(s.id)
  const have = new Set(existing.map((c) => c.id))
  const mine = (state.steps ?? []).filter((s) => !s.id.startsWith('edgecase:') && known(s))
  const bugs = buildBugRows({ state: { ...state, steps: mine }, includeKnown: true, secrets, existing: [] })
  const failing = mine.filter((s) => s.status === 'fail' || s.status === 'known')
  const out = []
  const add = (s, why, expect) => {
    const id = `${slug(s.id)}-${why}`
    if (have.has(id) || out.some((o) => o.id === id)) return
    out.push({ id, flow, after: s.id, title: `${s.title} (${why})`, expect, check: 'note-only', why })
  }
  failing.forEach((s, i) => add(s, 'recheck', bugs[i]?.Expected ?? `${s.title} passes.`))
  for (const s of mine) if (s.status === 'pass' && s.label === 'OBSERVED') add(s, 'observed', `${s.title}: confirm what you saw (${String(s.detail ?? '').slice(0, 120)})`)
  for (const s of mine) if (s.status === 'skip' && !/^Skipped \(resumed/.test(s.detail ?? '')) add(s, 'not-run', `${s.title} should be checked by hand (${String(s.detail ?? '').slice(0, 120)})`)
  return out
}

/** The numbered list `edgecase suggest` prints. */
export function formatSuggestions(runId, suggestions, header = '') {
  if (!suggestions.length) return `Run ${runId}: nothing to suggest (every step was VERIFIED).`
  const rows = suggestions.map((s, i) => `${String(i + 1).padStart(2)}. ${s.id}  [${s.flow} after ${s.after}] (${s.why})\n      ${s.expect}`)
  return [`Run ${runId}${header ? `: ${header}` : ''}. Candidate edge cases (all start as note-only):`, ...rows, 'Accept some with: ecocrew-qa edgecase suggest --accept 1,3  (then edit the file to turn a note into a real check)'].join('\n')
}

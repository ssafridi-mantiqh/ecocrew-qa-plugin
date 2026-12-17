/** Turns chain files into orchestrator steps and runs them: slice 1's confirmation, redaction, session and report rules apply. */
import { executeSteps } from '../orchestrator.mjs'
import { resolveArgs } from './args.mjs'
import { readCustomerGroup } from '../admin/groups.mjs'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

let routesCache
const loadRoutes = () => (routesCache ??= JSON.parse(readFileSync(fileURLToPath(new URL('../../data/routes.json', import.meta.url)), 'utf8')).routes)

const norm = (v) => String(v?.name ?? v).trim().toLowerCase()
const isList = (v) => Array.isArray(v)

function sameItems(left, right, explain) {
  if (!isList(left) || !isList(right)) throw new Error(`${explain}: one side did not load (left ${isList(left) ? `${left.length} items` : 'missing'}, right ${isList(right) ? `${right.length} items` : 'missing'})`)
  if (left.length === 0 && right.length === 0) throw new Error(`${explain}: both sides are empty, so nothing was compared`)
  const l = new Map(left.map((x) => [norm(x), String(x?.name ?? x).trim()]))
  const r = new Map(right.map((x) => [norm(x), String(x?.name ?? x).trim()]))
  const onlyL = [...l].filter(([k]) => !r.has(k)).map(([, v]) => v)
  const onlyR = [...r].filter(([k]) => !l.has(k)).map(([, v]) => v)
  if (onlyL.length || onlyR.length) throw new Error(`${explain}. only in left: ${onlyL.join(', ') || 'none'}; only in right: ${onlyR.join(', ') || 'none'}`)
  return `${l.size} items match`
}

function subsetOf(left, right, explain) {
  if (!isList(left) || !isList(right) || left.length === 0) throw new Error(`${explain}: nothing to compare (left ${isList(left) ? left.length : 'missing'}, right ${isList(right) ? right.length : 'missing'})`)
  const r = new Set(right.map(norm))
  const missing = left.filter((x) => !r.has(norm(x))).map((x) => String(x?.name ?? x))
  if (missing.length) throw new Error(`${explain}. missing on the right: ${missing.join(', ')}`)
  return `${left.length} items are all present`
}

function equalsOp(left, right, step) {
  if (left === undefined || right === undefined || left === null || right === null) throw new Error(`${step.explain}: a value did not load (left ${left ?? 'missing'}, right ${right ?? 'missing'})`)
  const same = typeof left === 'number' && typeof right === 'number' && step.approx ? Math.abs(left - right) <= step.approx : JSON.stringify(left) === JSON.stringify(right)
  if (!same) throw new Error(`${step.explain}. left ${JSON.stringify(left)} vs right ${JSON.stringify(right)}`)
  return `equal (${JSON.stringify(left)})`
}

function visibility(op, left, step) {
  if (!isList(left)) throw new Error(`${step.explain}: the list did not load`)
  const present = left.map(norm).includes(norm(step.value))
  if (op === 'visible' && !present) throw new Error(`${step.explain}. "${step.value}" is not in: ${left.join(', ')}`)
  if (op === 'not-visible' && present) throw new Error(`${step.explain}. "${step.value}" is shown`)
  return `${step.value} ${op === 'visible' ? 'is shown' : 'is hidden'}`
}

function emptyOp(left, explain) {
  if (!isList(left)) throw new Error(`${explain}: the list did not load`)
  if (left.length) throw new Error(`${explain}. found: ${left.join(', ')}`)
  return 'none found'
}

function differsOp(left, right, explain) {
  if (left === undefined || right === undefined || left === null || right === null) throw new Error(`${explain}: a value did not load`)
  if (JSON.stringify(left) === JSON.stringify(right)) throw new Error(`${explain}. both are ${JSON.stringify(left)}`)
  return 'the two values differ'
}

function compare(step, vars) {
  const left = vars[step.left]
  const right = step.right !== undefined ? vars[step.right] : undefined
  if (step.expect === 'same-items') return sameItems(left, right, step.explain)
  if (step.expect === 'subset-of') return subsetOf(left, right, step.explain)
  if (step.expect === 'equals') return equalsOp(left, right, step)
  if (step.expect === 'empty') return emptyOp(left, step.explain)
  if (step.expect === 'differs') return differsOp(left, right, step.explain)
  return visibility(step.expect, left, step)
}

const summary = (v) => (Array.isArray(v) ? `${v.length} items` : v === undefined ? 'nothing' : JSON.stringify(v).slice(0, 160))

/** One orchestrator step per chain step (and per cleanup step, which always runs). */
export function chainToSteps(chain, vocabulary) {
  const vars = {}
  const mutates = !!chain.needs?.mutates
  const make = (step, id, always) => ({
    id,
    title: `${chain.title}: ${step.expect ? `expect ${step.expect}` : `${step.admin ?? `${step.app} app`} ${step.do}`}`,
    mutates,
    usesAdmin: step.admin !== undefined && !vocabulary[step.do]?.hq,
    always,
    known: step.expect && chain.known ? chain.known : undefined,
    how: always ? step.how : undefined,
    async run(ctx) {
      if (step.expect) return { label: 'VERIFIED', detail: compare(step, vars) }
      const handler = vocabulary[step.do]
      process.stderr.write(`  [${new Date().toISOString().slice(11, 19)}] ${id} ${step.do}\n`) // progress, so a slow step is not mistaken for a hang
      const session = step.admin !== undefined ? ctx.sessions?.[step.admin] : undefined
      if (step.admin !== undefined && !session) throw new Error(`Persona ${step.admin} is not configured in this run`)
      ctx.autoPicked ??= {}
      const args = await resolveArgs(step.args ?? {}, { ...ctx, declared: chain.inputs ?? [], persona: step.admin, routes: loadRoutes(), cityOptions: () => (ctx.sessions?.superAdmin ?? Object.values(ctx.sessions ?? {})[0]).cityOptions(), customerGroup: () => (ctx.state.customerGroup ??= readCustomerGroup(ctx.sessions?.superAdmin ?? Object.values(ctx.sessions ?? {})[0], ctx.config.customer?.mobile)) })
      if (Object.keys(ctx.autoPicked).length) ctx.state.notes = [...new Set([...(ctx.state.notes ?? []), ...Object.entries(ctx.autoPicked).map(([k, v]) => `${k} was picked automatically: ${v}. Set ${k === 'group' ? 'customer.group' : k === 'comparisonCity' ? 'city.comparisonName' : `city.${k}`} in your config to choose another.`)])]
      const value = await handler(ctx, args, { session, app: step.app, persona: step.admin, vars, stepId: id })
      if (step.save) vars[step.save] = value
      return { label: 'VERIFIED', detail: `${step.do}: ${summary(value)}` }
    }
  })
  return [
    ...chain.steps.map((s, i) => make(s, `${chain.id}:${i + 1}`, false)),
    ...(chain.cleanup ?? []).map((s, i) => make(s, `${chain.id}:cleanup-${i + 1}`, true))
  ]
}

/** Runs chains one after another: a failing chain does not stop the next, and the data-change question is asked once. */
export async function runChains(ctx, chains, vocabulary) {
  let answer
  const confirm = async (message) => (answer ??= await ctx.confirm(message))
  for (const chain of chains) {
    const steps = chainToSteps(chain, vocabulary)
    const before = ctx.state.steps.length
    await executeSteps(steps, { ...ctx, confirm })
    // records the product cannot remove (a chain's `leaves` note) are always reported, even when everything passed
    if (chain.leaves && ctx.state.steps.slice(before).some((r) => r.status === 'pass' && !r.id.includes('cleanup'))) (ctx.state.leftovers ??= []).push({ chain: chain.id, step: `${chain.id}:leaves`, how: chain.leaves })
    // a cleanup step that did not pass means something may be left behind: say how a person removes it
    for (const r of ctx.state.steps.slice(before)) {
      const cleanup = steps.find((s) => s.id === r.id && s.always)
      if (cleanup && r.status === 'fail') (ctx.state.leftovers ??= []).push({ chain: chain.id, step: r.id, how: cleanup.how })
    }
  }
  return ctx.state
}

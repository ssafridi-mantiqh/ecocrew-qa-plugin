/** What every run does at the end: network summary, state file, report and the help for a failed step. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { collectNetwork } from './netrecorder.mjs'
import { saveState } from './state.mjs'
import { writeReport, runOutcome } from './report.mjs'
import { writeHtmlReport } from './report-html.mjs'
import { humanHelp } from './hints.mjs'
import { gateHelp } from './human-gate.mjs'
import { buildCoverage } from './coverage.mjs'
import { summarizeChainResults } from './chains/runall.mjs'
import { MODULES } from './chains/load.mjs'

/** Saves state and report so far, so a crash or a long run still leaves a readable report. Never throws: a checkpoint must not break a run. */
export function writeProgress({ state, runDir, secrets = [], progress }) {
  try {
    state.progress = progress ?? `${state.steps.length} step${state.steps.length === 1 ? '' : 's'} done`
    saveState(state, runDir, secrets)
    return writeReport(state, runDir, { secrets })
  } catch { return null }
}

/** The run could not start (sign-in or network failed): say so in a report, print where it is, and return the exit code. */
export function setupFailed({ state, runDir, secrets = [], error, log = console.error }) {
  state.setupError = String(error?.message ?? error).split('\n')[0].slice(0, 200)
  delete state.progress
  saveState(state, runDir, secrets)
  const path = writeReport(state, runDir, { secrets })
  log(`Could not start the run: ${state.setupError}\nReport: ${path}`)
  return 1
}

/** Writes the run folder files and returns the process exit code. */
export function finishRun({ state, runDir, config, rt, secrets, log = console.log }) {
  delete state.progress
  mkdirSync(runDir, { recursive: true })
  if (config.run.network?.enabled !== false) {
    state.network = collectNetwork(rt.sessions, config.run.network)
    writeFileSync(join(runDir, 'network.json'), JSON.stringify(state.network, null, 2))
  }
  saveState(state, runDir, secrets)
  if (state.chainMeta?.length) writeFileSync(join(runDir, 'coverage.md'), buildCoverage({ chains: state.chainMeta, results: summarizeChainResults(state.steps, state.chainsRun, state.skippedChains ?? []), skipped: state.skippedChains ?? [], modules: MODULES }))
  const path = writeReport(state, runDir, { secrets })
  const html = writeHtmlReport(state, runDir, { secrets })
  const stuck = state.steps.find((s) => s.status === 'fail')
  for (const g of state.gates ?? []) log(`\nA person has to decide:\n${gateHelp(g).map((h) => `  - ${h}`).join('\n')}`)
  if (stuck) log(`\nStopped at "${stuck.title}". What to do:\n${humanHelp(stuck.id, state.runId).map((h) => `  - ${h}`).join('\n')}`)
  log(`\nResult: ${runOutcome(state).title}\nReport: ${path}\nHTML report: ${html}`)
  return runOutcome(state).exitCode
}

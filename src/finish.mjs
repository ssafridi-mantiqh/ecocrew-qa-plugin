/** What every run does at the end: network summary, state file, report and the help for a failed step. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { collectNetwork } from './netrecorder.mjs'
import { saveState } from './state.mjs'
import { writeReport, runOutcome } from './report.mjs'
import { humanHelp } from './hints.mjs'

/** Writes the run folder files and returns the process exit code. */
export function finishRun({ state, runDir, config, rt, secrets, log = console.log }) {
  mkdirSync(runDir, { recursive: true })
  if (config.run.network?.enabled !== false) {
    state.network = collectNetwork(rt.sessions, config.run.network)
    writeFileSync(join(runDir, 'network.json'), JSON.stringify(state.network, null, 2))
  }
  saveState(state, runDir, secrets)
  const path = writeReport(state, runDir, { secrets })
  const stuck = state.steps.find((s) => s.status === 'fail')
  if (stuck) log(`\nStopped at "${stuck.title}". What to do:\n${humanHelp(stuck.id, state.runId).map((h) => `  - ${h}`).join('\n')}`)
  log(`\nReport: ${path}`)
  return runOutcome(state).exitCode
}

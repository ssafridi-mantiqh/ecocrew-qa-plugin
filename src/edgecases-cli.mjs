/** `ecocrew-qa edgecase add|list|suggest`: the tester teaches the plugin an edge case. Reads and appends one local file, nothing else. */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CHECKS, FLOWS, edgeCasesPath, loadEdgeCases, buildEntry, appendEdgeCase, formatEdgeCaseList, suggestEdgeCases, formatSuggestions } from './edgecases.mjs'
import { loadState } from './state.mjs'

const valueOf = (argv, flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] ?? null : null)

/** The newest run folder that has a run_state.json, or null. */
export function latestRunId(runsDir, from = null) {
  if (from) return existsSync(join(runsDir, from, 'run_state.json')) ? from : null
  if (!existsSync(runsDir)) return null
  return readdirSync(runsDir).filter((n) => n.startsWith('run-') && existsSync(join(runsDir, n, 'run_state.json'))).sort().at(-1) ?? null
}

/** Asks until `valid(answer)` gives no problem; a blank answer to an optional question is returned as ''. */
async function askUntil(ask, question, check) {
  for (;;) {
    const answer = String((await ask(question)) ?? '').trim()
    const problem = check(answer)
    if (!problem) return answer
    console.error(`  ${problem}`)
  }
}

export async function runEdgeCaseCommand({ argv, config, home, runsDir, ask, interactive, stepIds, secrets = [], log = console.log, error = console.error }) {
  const action = argv[1]
  const path = edgeCasesPath(config, home.root)
  if (action === 'list') {
    try { log(formatEdgeCaseList(loadEdgeCases(path, { stepIds }))); return 0 } catch (err) { error(err.message); return 2 }
  }
  if (action === 'add') {
    if (!interactive) { error('edgecase add asks questions: run it in a terminal.'); return 2 }
    const flow = await askUntil(ask, `Which flow (${FLOWS.join(' or ')})? `, (a) => (FLOWS.includes(a) ? '' : `Type ${FLOWS.join(' or ')}.`))
    log(`Steps of ${flow}: ${stepIds[flow].join(', ')}`)
    const after = await askUntil(ask, 'Run the check after which step? ', (a) => (stepIds[flow].includes(a) ? '' : 'Pick one of the step names above.'))
    const title = await askUntil(ask, 'Short title: ', (a) => (a ? '' : 'A title is needed.'))
    const expect = await askUntil(ask, 'What should be true, in your own words? ', (a) => (a ? '' : 'Say what you expect.'))
    log(`Checks:\n${Object.entries(CHECKS).map(([k, v]) => `  ${k}: ${v.hint}`).join('\n')}`)
    const check = await askUntil(ask, 'Which check? ', (a) => (CHECKS[a] ? '' : `Pick one of: ${Object.keys(CHECKS).join(', ')}.`))
    const answers = { flow, after, title, expect, check }
    for (const p of CHECKS[check].params) answers[p] = await askUntil(ask, `${p}: `, (a) => (a ? '' : `${p} is needed.`))
    const id = await askUntil(ask, 'Id (lowercase words with dashes): ', (a) => (/^[a-z0-9][a-z0-9-]*$/.test(a) ? '' : 'Use lowercase words joined by dashes, for example assigned-shows-name.'))
    try {
      appendEdgeCase(path, buildEntry({ ...answers, id }, { stepIds }), { stepIds })
    } catch (err) { error(err.message); return 2 }
    log(`Added ${id} to ${path}. It runs in the next "ecocrew-qa run ${flow}". The file is git-ignored: it stays on your machine.`)
    return 0
  }
  if (action === 'suggest') {
    const runId = latestRunId(runsDir, valueOf(argv, '--from'))
    if (!runId) { error('No finished run found. Run a flow first, or pass --from <runId>.'); return 2 }
    const state = loadState(join(runsDir, runId, 'run_state.json'))
    const reportPath = join(runsDir, runId, 'report.md')
    const verdict = existsSync(reportPath) ? readFileSync(reportPath, 'utf8').split('\n').find((l) => l.trim()) ?? '' : ''
    let existing
    try { existing = loadEdgeCases(path, { stepIds }) } catch (err) { error(err.message); return 2 }
    const found = suggestEdgeCases({ state, existing, secrets, stepIds })
    const accept = valueOf(argv, '--accept')
    if (!accept) { log(formatSuggestions(runId, found, verdict.replace(/^#+\s*/, ''))); return 0 }
    const picks = accept.split(',').map((n) => Number(n.trim()))
    if (picks.some((n) => !Number.isInteger(n) || n < 1 || n > found.length)) { error(`--accept takes numbers from 1 to ${found.length}, for example --accept 1,3`); return 2 }
    for (const n of picks) {
      const { why, ...entry } = found[n - 1]
      try { appendEdgeCase(path, buildEntry(entry, { stepIds }), { stepIds }) } catch (err) { error(err.message); return 2 }
      log(`Added ${entry.id} (note-only). Edit ${path} to turn it into a real check.`)
    }
    return 0
  }
  error('Usage: ecocrew-qa edgecase add | list | suggest [--from <runId>] [--accept 1,3]')
  return 2
}

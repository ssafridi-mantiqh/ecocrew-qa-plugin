/** The agent-feedback file and the bundle a tester sends back to the maintainers (redacted, no raw device logs). */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { redact } from './state.mjs'

const LISTS = ['stuckPoints', 'unclearInstructions', 'retries', 'missingChecks', 'stepTimings']

/** Error messages for an agent_feedback.json object; empty when valid. */
export function validateFeedback(obj) {
  const errors = []
  for (const key of LISTS) {
    if (obj?.[key] === undefined) errors.push(`missing ${key} (a list)`)
    else if (!Array.isArray(obj[key])) errors.push(`${key} must be a list`)
  }
  return errors
}

const scrubText = (text, secrets) => secrets.filter((s) => s && s.length >= 4).reduce((t, s) => t.split(s).join('[redacted]'), redact(text))

function pngs(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) pngs(p, out)
    else if (name.endsWith('.png')) out.push(p)
  }
  return out
}

/** Copies the run's report, state, network summary and feedback into outDir. Screenshots only when the run failed. */
export function bundleFeedback({ runDir, outDir, secrets = [], failed = false }) {
  const feedbackPath = join(runDir, 'agent_feedback.json')
  if (existsSync(feedbackPath)) {
    const errors = validateFeedback(JSON.parse(readFileSync(feedbackPath, 'utf8')))
    if (errors.length) throw new Error(`agent_feedback.json is not valid: ${errors.join('; ')}`)
  }
  mkdirSync(outDir, { recursive: true })
  const files = []
  for (const name of ['report.md', 'run_state.json', 'network.json', 'agent_feedback.json']) {
    const src = join(runDir, name)
    if (!existsSync(src)) continue
    writeFileSync(join(outDir, name), scrubText(readFileSync(src, 'utf8'), secrets))
    files.push(name)
  }
  if (failed) {
    const shots = pngs(join(runDir, 'maestro'))
    if (shots.length) {
      mkdirSync(join(outDir, 'screenshots'), { recursive: true })
      shots.forEach((p, i) => copyFileSync(p, join(outDir, 'screenshots', `${i + 1}-${p.split('/').pop()}`)))
      files.push('screenshots')
    }
  }
  return { files }
}

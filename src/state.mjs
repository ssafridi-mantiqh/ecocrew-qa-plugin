import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

const SECRET_KEY = /^(password|token|accesstoken|authorization)$/i

export function createRunState(config) {
  const now = new Date()
  const stamp = now.toISOString().replace(/[-:T]/g, '').slice(0, 14)
  return {
    runId: `run-${stamp}-${randomBytes(3).toString('hex')}`,
    startedAt: now.toISOString(),
    config,
    values: {},
    steps: [],
    differences: [],
    errors: []
  }
}

export function setValue(state, key, value) {
  state.values[key] = value
}

export function recordStep(state, result) {
  state.steps.push(result)
}

/** Notes where the super-admin and sub-admin views disagreed; empty findings are not recorded. */
export function recordDifferences(state, step, messages) {
  if (messages.length) state.differences.push({ step, messages })
}

/** Deep copy with secret-looking keys blanked and `token=…` query values masked in strings. */
export function redact(value) {
  if (typeof value === 'string') return value.replace(/token=[^&\s"']+/g, 'token=[redacted]')
  if (Array.isArray(value)) return value.map(redact)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, SECRET_KEY.test(k) ? '[redacted]' : redact(v)])
    )
  }
  return value
}

function scrub(value, secrets) {
  if (typeof value === 'string') return secrets.includes(value) ? '[redacted]' : value
  if (Array.isArray(value)) return value.map((v) => scrub(v, secrets))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, secrets)]))
  }
  return value
}

/** Writes run_state.json (redacted, with exact-match secrets removed) and returns its path. */
export function saveState(state, dir, secrets = []) {
  const known = secrets.filter(Boolean)
  const safe = scrub(redact(state), known)
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'run_state.json')
  writeFileSync(path, JSON.stringify(safe, null, 2))
  return path
}

/** Reads a saved run_state.json back (used to resume a run with the values already read). */
export function loadState(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

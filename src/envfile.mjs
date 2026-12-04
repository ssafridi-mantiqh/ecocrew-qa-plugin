import { readFileSync } from 'node:fs'

/**
 * Reads KEY=VALUE lines. Only a line that starts with # is a comment: a # inside a value is part of the value
 * (passwords contain them; Node's own loader would cut the value there). Matching quotes around a value are removed.
 */
export function parseEnvText(text) {
  const out = {}
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/)
    if (!m) continue
    let v = m[2].trim()
    if (v.length >= 2 && ((v[0] === '"' && v.at(-1) === '"') || (v[0] === "'" && v.at(-1) === "'"))) v = v.slice(1, -1)
    out[m[1]] = v
  }
  return out
}

/** Loads a .env file into process.env without overriding variables that are already set. */
export function loadEnvInto(file, env = process.env) {
  for (const [k, v] of Object.entries(parseEnvText(readFileSync(file, 'utf8')))) if (env[k] === undefined) env[k] = v
}

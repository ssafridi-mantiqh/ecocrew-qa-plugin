/** Removes secret values from the text files of a folder (Maestro debug output records every value typed into the phone). */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const TEXT = /\.(log|json|txt|yaml|yml|md|html)$/i

/** Replaces each secret (4+ characters) with [redacted] in every text file under `dir`. Returns how many files changed. */
export function scrubDirectory(dir, secrets) {
  const known = (secrets ?? []).filter((s) => s && s.length >= 4)
  if (!known.length || !existsSync(dir)) return { changed: 0 }
  let changed = 0
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const path = join(d, name)
      const stat = statSync(path)
      if (stat.isDirectory()) walk(path)
      else if (TEXT.test(name) && stat.size < 20 * 1024 * 1024) {
        const text = readFileSync(path, 'utf8')
        const clean = known.reduce((t, s) => t.split(s).join('[redacted]'), text)
        if (clean !== text) { writeFileSync(path, clean); changed++ }
      }
    }
  }
  walk(dir)
  return { changed }
}

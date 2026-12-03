/** Where the tool keeps its state: config, .env, runs, browser sessions and feedback bundles. */
import { existsSync, mkdirSync, writeFileSync, chmodSync } from 'node:fs'
import { homedir as osHomedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * ECOCREW_QA_HOME wins; else the current folder when it already holds a config (developing in the repo);
 * else ~/.ecocrew-qa. ECOCREW_QA_CONFIG may still point at one config file.
 */
export function resolveHome({ env = process.env, cwd = process.cwd(), homedir = osHomedir() } = {}) {
  let root
  if (env.ECOCREW_QA_HOME) root = env.ECOCREW_QA_HOME
  else if (existsSync(join(cwd, 'ecocrew.qa.config.json'))) root = cwd
  else root = join(homedir, '.ecocrew-qa')
  return {
    root,
    configPath: () => env.ECOCREW_QA_CONFIG || join(root, 'ecocrew.qa.config.json'),
    envPath: () => join(root, '.env'),
    runsDir: () => join(root, 'runs'),
    sessionsDir: () => join(root, 'sessions'),
    feedbackDir: () => join(root, 'feedback-bundles')
  }
}

/** Writes a file only the owner can read (browser sessions hold live cookies). */
export function writePrivateFile(path, content) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content, { mode: 0o600 })
  chmodSync(path, 0o600)
}

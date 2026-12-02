/** Guards for data-changing runs, and per-run overrides of the environment. */

const SAFE_WORDS = new Set(['sandbox', 'staging', 'stage', 'test', 'dev', 'qa', 'uat', 'preview', 'localhost', '127'])

/** True unless a whole word of the host says sandbox, staging, test, dev, qa, uat, preview or local. Unparseable urls count as production. */
export function isProductionLike(url) {
  try { return !new URL(url).hostname.toLowerCase().split(/[.\-_]/).some((w) => SAFE_WORDS.has(w)) } catch { return true }
}

/** Throws when a run that changes data targets a production-like url, unless the tester said so explicitly. */
export function assertDataChangesAllowed(config, { changesData, allowProduction = false }) {
  if (!changesData || allowProduction) return
  if (isProductionLike(config.env.adminUrl)) {
    throw new Error(`${config.env.adminUrl} looks like production and this run creates or changes data. Use a sandbox or staging url, or add --allow-production-writes if you really mean it.`)
  }
}

const valueOf = (argv, flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] ?? null : null)
const trim = (u) => String(u).replace(/\/+$/, '')

/** A copy of the config with --url (admin) and --api (API base) applied for this run only. */
export function applyOverrides(config, argv) {
  const url = valueOf(argv, '--url')
  const api = valueOf(argv, '--api')
  if (url && !api) throw new Error('--url needs --api too: the API host cannot be guessed from the admin url')
  const out = { ...config, env: { ...config.env } }
  if (url) out.env.adminUrl = trim(url)
  if (api) out.env.apiBase = trim(api)
  return out
}

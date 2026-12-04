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

/** True unless a whole word of the API host or path (".../sandbox") says sandbox, staging, test... Empty means "not known yet". */
function apiLooksProduction(apiBase) {
  try {
    const u = new URL(apiBase)
    return !`${u.hostname}${u.pathname}`.toLowerCase().split(/[./\-_]/).some((w) => SAFE_WORDS.has(w))
  } catch { return true }
}

/** The second production check: once the API base is known (configured or detected), data-changing runs must not hit a production API. */
export function assertApiBaseAllowed(apiBase, { changesData, allowProduction = false }) {
  if (!changesData || allowProduction || !apiBase) return
  if (apiLooksProduction(apiBase)) {
    throw new Error(`The API ${apiBase} looks like production and this run creates or changes data. Use a sandbox API, or add --allow-production-writes if you really mean it.`)
  }
}

/** A finding text when the configured API base differs from the one the admin actually calls; null when equal or nothing to compare. */
export function compareApiBase(configured, detected) {
  const t = (u) => String(u ?? '').replace(/\/+$/, '')
  if (!t(configured) || !t(detected) || t(configured) === t(detected)) return null
  return `API base mismatch: configured ${t(configured)} but the admin calls (detected) ${t(detected)}. Check which one is right before trusting results.`
}

const valueOf = (argv, flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] ?? null : null)
const trim = (u) => String(u).replace(/\/+$/, '')

/** A copy of the config with --env, --url, --api and --city applied for this run only. --url alone clears apiBase so the session detects it. */
export function applyOverrides(config, argv) {
  const url = valueOf(argv, '--url')
  const api = valueOf(argv, '--api')
  const envName = valueOf(argv, '--env')
  const city = valueOf(argv, '--city')
  const out = { ...config, env: { ...config.env } }
  if (city) out.city = { ...config.city, name: city }
  if (argv.includes('--cancel-on-stop')) out.run = { ...config.run, cancelOnStop: true }
  const exec = valueOf(argv, '--executive-payment')
  const payout = valueOf(argv, '--payout')
  if (exec !== null && !['Cash', 'UPI', 'Donation'].includes(exec)) throw new Error(`--executive-payment must be Cash, UPI or Donation (got "${exec}")`)
  if (payout !== null && !['Donation', 'UPI'].includes(payout)) throw new Error(`--payout must be Donation or UPI (got "${payout}"); Cash is chosen by the executive`)
  if (exec) out.run = { ...(out.run ?? config.run), executivePayment: exec }
  if (payout) out.run = { ...(out.run ?? config.run), customerPayout: payout }
  if (envName) {
    const known = Object.keys(config.environments ?? {})
    const e = config.environments?.[envName]
    if (!e) throw new Error(`Unknown environment "${envName}". Known: ${known.join(', ') || '(none; add environments to your config)'}`)
    out.env.adminUrl = trim(e.adminUrl)
    out.env.apiBase = e.apiBase ? trim(e.apiBase) : ''
  }
  if (url) {
    out.env.adminUrl = trim(url)
    if (!api && !envName) out.env.apiBase = ''
  }
  if (api) out.env.apiBase = trim(api)
  return out
}

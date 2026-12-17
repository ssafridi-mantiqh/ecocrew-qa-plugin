import { readFileSync } from 'node:fs'

export const DEFAULTS = Object.freeze({
  environments: {},
  env: {
    // no default target: a run must name its admin (--url, config or ECOCREW_ADMIN_URL), never fall back to a sandbox silently
    adminUrl: '',
    apiBase: '',
    userAppServer: 'SIT'
  },
  city: { name: '' },
  customer: { mobile: '' },
  executive: { mobile: '' },
  manager: { mobile: '' },
  personas: { superAdmin: { email: '' }, subAdmin: null },
  device: { serial: null },
  edgeCases: { file: 'ecocrew.edgecases.yaml' },
  run: {
    edgeCases: false,
    showBrowser: true,
    businessRules: true,
    network: { enabled: true, slowMs: 3000, knownSlow: ['/pickup-schedule'], expected401: ['/session/refresh'], knownExternal: ['static.cloudflareinsights.com'] },
    customerPayout: 'Donation',
    executivePayment: 'Cash',
    weightKg: 'random',
    material: 'random',
    slot: 'Evening'
  }
})

const SECRETS = {
  superAdmin: 'ECOCREW_SUPERADMIN_PASSWORD',
  subAdmin: 'ECOCREW_SUBADMIN_PASSWORD',
  customerOtp: 'ECOCREW_CUSTOMER_OTP',
  executive: 'ECOCREW_EXECUTIVE_PASSWORD',
  manager: 'ECOCREW_MANAGER_PASSWORD'
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

function merge(base, over) {
  if (!isPlainObject(over)) return over === undefined ? base : over
  const out = { ...(isPlainObject(base) ? base : {}) }
  for (const [k, v] of Object.entries(over)) {
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? merge(out[k], v) : v
  }
  return out
}

/** Non-secret identifiers a tester may keep in ~/.ecocrew-qa/.env, and the config field each one sets. Passwords and the OTP stay in env only. */
export const ENV_FIELDS = [
  ['ECOCREW_ADMIN_URL', ['env', 'adminUrl']],
  ['ECOCREW_API_BASE', ['env', 'apiBase']],
  ['ECOCREW_CITY', ['city', 'name']],
  ['ECOCREW_SUPERADMIN_EMAIL', ['personas', 'superAdmin', 'email']],
  ['ECOCREW_SUBADMIN_EMAIL', ['personas', 'subAdmin', 'email']],
  ['ECOCREW_SUBADMIN_ROLE', ['personas', 'subAdmin', 'role']],
  ['ECOCREW_CUSTOMER_MOBILE', ['customer', 'mobile']],
  ['ECOCREW_EXECUTIVE_MOBILE', ['executive', 'mobile']],
  ['ECOCREW_MANAGER_MOBILE', ['manager', 'mobile']]
]

/** The env identifiers as a partial config: a set variable wins over the config file (--url/--env/--city win over both). */
export function configFromEnv(env = process.env) {
  const out = {}
  for (const [name, path] of ENV_FIELDS) {
    const v = String(env[name] ?? '').trim()
    if (!v) continue
    let o = out
    for (const k of path.slice(0, -1)) o = o[k] ??= {}
    o[path.at(-1)] = path[1] === 'adminUrl' || path[1] === 'apiBase' ? v.replace(/\/+$/, '') : v
  }
  return out
}

/** Loads the (secret-free) config file over the defaults, then the identifiers from env. Passwords are never read here. */
export function loadConfig(path, env = process.env) {
  const fromFile = path ? JSON.parse(readFileSync(path, 'utf8')) : {}
  return merge(merge(structuredClone(DEFAULTS), fromFile), configFromEnv(env))
}

/** Why a run cannot start for lack of a target or Super Admin login; null when both are set. */
export function missingTarget(config) {
  if (!config.env?.adminUrl) return 'No admin URL is set. Put ECOCREW_ADMIN_URL=<https://your-admin> in ~/.ecocrew-qa/.env, pass --url <adminUrl>, or run: ecocrew setup --url <adminUrl> --email <superAdminEmail>'
  if (!config.personas?.superAdmin?.email) return 'No Super Admin email is set. Put ECOCREW_SUPERADMIN_EMAIL=<email> in ~/.ecocrew-qa/.env, or run: ecocrew setup --email <superAdminEmail>'
  return null
}

/** A partial config (or null) filled out with the defaults; used by the interview. */
export function withDefaults(partial) {
  return merge(structuredClone(DEFAULTS), partial ?? {})
}

/** Admin personas that can sign in: the Super Admin always, plus every other persona that has an email. */
export function personaNames(config) {
  const others = Object.entries(config.personas ?? {}).filter(([k, v]) => k !== 'superAdmin' && v?.email).map(([k]) => k)
  return ['superAdmin', ...others]
}

/** The environment variable holding a persona's password: ECOCREW_SUPERADMIN_PASSWORD, ECOCREW_SUBADMIN_PASSWORD, ECOCREW_<NAME>_PASSWORD. */
export function passwordVarFor(persona) {
  if (persona === 'superAdmin') return SECRETS.superAdmin
  if (persona === 'subAdmin') return SECRETS.subAdmin
  return `ECOCREW_${persona.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase()}_PASSWORD`
}

/** web = Web Admin only; full = also the phone apps. --profile wins; phone chains or `order b2c|b2b` mean full. */
export function chooseProfile({ argv = [], needsPhone = false } = {}) {
  const i = argv.indexOf('--profile')
  if (i >= 0) {
    const p = argv[i + 1]
    if (p !== 'web' && p !== 'full') throw new Error(`--profile must be web or full (got "${p}")`)
    return p
  }
  return needsPhone || (argv[0] === 'order' && (argv[1] === 'b2c' || argv[1] === 'b2b')) ? 'full' : 'web'
}

/** Returns human-readable problems; an empty array means the config and environment are usable for the profile. */
export function validateConfig(config, env = process.env, { profile = 'full', personas = null, hasSession = () => false } = {}) {
  const errors = []
  const names = personas ?? personaNames({ ...config, personas: { ...config.personas, superAdmin: { email: 'x' } } })
  // a persona with a saved login session needs no password until that session expires (openSession then asks)
  const required = names.filter((p) => !hasSession(p)).map(passwordVarFor)
  if (profile === 'full') required.push(SECRETS.customerOtp, SECRETS.executive, SECRETS.manager)
  for (const name of required) {
    if (!env[name]) errors.push(`${name} is not set`)
  }
  if (profile !== 'full') return errors
  const payout = config.run?.customerPayout
  if (payout !== 'Donation' && payout !== 'UPI') {
    errors.push(`run.customerPayout must be Donation or UPI (got "${payout}"); Cash is chosen by the executive, not the customer`)
  }
  return errors
}

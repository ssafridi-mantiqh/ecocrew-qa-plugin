import { readFileSync } from 'node:fs'

export const DEFAULTS = Object.freeze({
  environments: {},
  env: {
    adminUrl: 'https://ecocrew-sandbox.mantiqh.in',
    apiBase: 'https://ecocrew.mantiqh.in/sandbox',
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

/** Loads the (secret-free) config file over the defaults. Secrets are never read here. */
export function loadConfig(path, _env = process.env) {
  const defaults = structuredClone(DEFAULTS)
  if (!path) return defaults
  const fromFile = JSON.parse(readFileSync(path, 'utf8'))
  return merge(defaults, fromFile)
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

/** web = Web Admin only; full = also the phone apps. --profile wins; phone chains or `run b2c` mean full. */
export function chooseProfile({ argv = [], needsPhone = false } = {}) {
  const i = argv.indexOf('--profile')
  if (i >= 0) {
    const p = argv[i + 1]
    if (p !== 'web' && p !== 'full') throw new Error(`--profile must be web or full (got "${p}")`)
    return p
  }
  return needsPhone || (argv[0] === 'run' && (argv[1] === 'b2c' || argv[1] === 'b2b')) ? 'full' : 'web'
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

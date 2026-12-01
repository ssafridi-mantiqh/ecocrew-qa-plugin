import { readFileSync } from 'node:fs'

export const DEFAULTS = Object.freeze({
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

/** Returns human-readable problems; an empty array means the config and environment are usable. */
export function validateConfig(config, env = process.env) {
  const errors = []
  const required = [SECRETS.superAdmin, SECRETS.customerOtp, SECRETS.executive, SECRETS.manager]
  if (config.personas?.subAdmin) required.push(SECRETS.subAdmin)
  for (const name of required) {
    if (!env[name]) errors.push(`${name} is not set`)
  }
  const payout = config.run?.customerPayout
  if (payout !== 'Donation' && payout !== 'UPI') {
    errors.push(`run.customerPayout must be Donation or UPI (got "${payout}"); Cash is chosen by the executive, not the customer`)
  }
  return errors
}

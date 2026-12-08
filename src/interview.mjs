/** One-question-at-a-time setup. `ask(question, default)` is injected so tests (and any UI) can script it. */
import { writeFileSync } from 'node:fs'
import { withDefaults } from './config.mjs'
import { isProductionLike } from './safety.mjs'

const orList = (choices) => choices.join(', ').replace(/, ([^,]*)$/, ' or $1')

const yesNo = (v) => ['yes', 'y', 'true'].includes(String(v).trim().toLowerCase()) ? true : ['no', 'n', 'false'].includes(String(v).trim().toLowerCase()) ? false : null

async function askChoice(ask, question, def, label, choices) {
  const normalise = (raw) => choices.find((c) => c.toLowerCase() === String(raw).trim().toLowerCase()) ?? null
  const first = await ask(question, def)
  if (first.trim() === '') return def
  const ok = normalise(first)
  if (ok) return ok
  const second = await ask(`${label} must be ${orList(choices)}. ${question}`, def)
  if (second.trim() === '') return def
  const ok2 = normalise(second)
  if (!ok2) throw new Error(`${label} must be ${orList(choices)} (got "${second}")`)
  return ok2
}

/** Asks the fourteen questions (plus an email question only when an email is missing). Writes nothing. */
export async function runInterview({ ask, existing, yes }) {
  const c = withDefaults(existing)
  if (yes) return c
  const keep = async (question, current) => {
    const a = (await ask(question, current ?? '')).trim()
    return a === '' ? current : a
  }

  c.env.adminUrl = await keep('Web admin URL', c.env.adminUrl)
  c.env.apiBase = await keep('API base URL', c.env.apiBase)
  c.env.userAppServer = await keep('User App server (SIT = sandbox)', c.env.userAppServer)

  const personaDefault = c.personas.subAdmin ? `sub ${c.personas.subAdmin.role}` : 'super'
  const persona = (await ask("Test as: 'super' (super admin only) or 'sub <role>' (plus that role's sub-admin)", personaDefault)).trim()
  if (persona !== '') {
    if (/^super/i.test(persona)) c.personas.subAdmin = null
    else {
      const role = persona.replace(/^sub\s*/i, '').trim() || c.personas.subAdmin?.role || ''
      c.personas.subAdmin = { email: c.personas.subAdmin?.email ?? '', role }
    }
  }
  if (!c.personas.superAdmin.email) c.personas.superAdmin.email = (await ask('Super admin email', '')).trim()
  if (c.personas.subAdmin && !c.personas.subAdmin.email) c.personas.subAdmin.email = (await ask('Sub-admin email', '')).trim()

  c.city.name = await keep('City to test in', c.city.name)
  c.customer.mobile = await keep('Customer mobile (the test customer)', c.customer.mobile)
  c.executive.mobile = await keep('Pickup executive mobile (the executive who collects the order)', c.executive.mobile)
  c.manager.mobile = await keep('Warehouse manager mobile', c.manager.mobile)
  const serial = (await ask('Device serial (blank = the only connected phone)', c.device.serial ?? '')).trim()
  if (serial !== '') c.device.serial = serial

  const edge = (await ask('Run the edge cases (wrong codes, missing order type)? yes or no', c.run.edgeCases ? 'yes' : 'no')).trim()
  if (edge !== '') {
    const v = yesNo(edge)
    if (v === null) throw new Error(`Edge cases must be yes or no (got "${edge}")`)
    c.run.edgeCases = v
  }

  c.run.customerPayout = await askChoice(ask, 'Customer payout choice (Donation or UPI)', c.run.customerPayout, 'Customer payout', ['Donation', 'UPI'])
  c.run.executivePayment = await askChoice(ask, 'Executive payment mode when closing the pickup (Cash, UPI or Donation)', c.run.executivePayment, 'Executive payment', ['Cash', 'UPI', 'Donation'])

  const weight = (await ask('Weight to collect, in kg (or random)', String(c.run.weightKg))).trim()
  if (weight.toLowerCase() === 'random') c.run.weightKg = 'random'
  else if (weight !== '') {
    const n = Number(weight)
    if (!(n > 0)) throw new Error(`Weight must be a number above 0 (got "${weight}")`)
    c.run.weightKg = n
  }
  c.run.slot = await askChoice(ask, 'Slot (Morning or Evening)', c.run.slot, 'Slot', ['Morning', 'Evening'])
  return c
}

/** Writes the config as JSON. The Config type has no secrets; passwords stay in environment variables. */
export function saveConfig(path, config) {
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`)
}

/**
 * Web-only setup: a URL, an optional environment name, the Super Admin email, optionally one more login, and optionally a city.
 * Passwords never come through here (they live in .env). Everything else is discovered from the live admin.
 */
export async function runWebInterview({ ask, existing }) {
  const c = withDefaults(existing)
  const keep = async (question, current) => {
    const a = (await ask(question, current ?? '')).trim()
    return a === '' ? current : a
  }
  c.env.adminUrl = (await keep('Web admin URL', c.env.adminUrl)).replace(/\/+$/, '')
  c.env.apiBase = ''
  const envName = (await ask('Name for this environment (for example sandbox, uat; blank to skip)', '')).trim()
  if (envName) c.environments = { ...(c.environments ?? {}), [envName]: { adminUrl: c.env.adminUrl } }
  c.personas.superAdmin.email = await keep('Super admin email', c.personas.superAdmin.email)
  const other = (await ask("Another admin login to test with? Type name=email (for example subAdmin=a@x.in) or leave blank", '')).trim()
  if (other) {
    const [name, email] = other.split('=').map((x) => x.trim())
    if (!name || !email) throw new Error('Another login must look like name=email')
    c.personas[name] = { ...(c.personas[name] ?? {}), email }
  }
  c.city.name = await keep('City to test in (blank = the Super Admin works across all cities)', c.city.name)
  return c
}

/** The flags `ecocrew setup` takes instead of questions (agents and scripts have no terminal to answer on). */
export const SETUP_FLAGS = ['--url', '--env', '--email', '--login', '--city']

const flagValue = (argv, flag) => (argv.includes(flag) ? String(argv[argv.indexOf(flag) + 1] ?? '').trim() : '')

/**
 * Setup in one shot from flags, over the existing config: --url, --env <name for this URL>, --email (Super Admin),
 * --login name=email, --city. Asks nothing; flags not given keep the existing (or default) values. Warnings say what to double-check.
 */
export function parseSetupArgs(argv, existing) {
  const c = withDefaults(existing)
  const url = flagValue(argv, '--url').replace(/\/+$/, '')
  if (url) { c.env.adminUrl = url; c.env.apiBase = '' }
  const envName = flagValue(argv, '--env')
  if (envName) c.environments = { ...(c.environments ?? {}), [envName]: { adminUrl: c.env.adminUrl } }
  const email = flagValue(argv, '--email')
  if (email) c.personas.superAdmin.email = email
  const login = flagValue(argv, '--login')
  if (login) {
    const [name, mail] = login.split('=').map((x) => x.trim())
    if (!name || !mail) throw new Error('--login must look like name=email')
    c.personas[name] = { ...(c.personas[name] ?? {}), email: mail }
  }
  const city = flagValue(argv, '--city')
  if (city) c.city.name = city
  // the env name is only a label: a production host saved as "sit" is still production
  if (!c.env.adminUrl) return { config: c, warnings: ['No admin URL saved yet: pass --url <adminUrl>, or put ECOCREW_ADMIN_URL in ~/.ecocrew-qa/.env. Nothing runs until one is set.'] }
  const warnings = isProductionLike(c.env.adminUrl) ? [`${c.env.adminUrl} looks like production${envName ? ` (saved as "${envName}")` : ''}: runs that change data will refuse it unless you add --allow-production-writes.`] : []
  return { config: c, warnings }
}

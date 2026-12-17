/**
 * The requirement gate: before a run, what each chain needs and what is missing. `skipped` = optional login not configured,
 * `blocked` = configured but something needed is absent, `ask` = a value a person must give (nothing is guessed).
 */
import { passwordVarFor, personaNames } from './config.mjs'
import { NAMED_DEFAULTS, placeholdersIn, isNamedDefault } from './inputs/declare.mjs'

const PHONE = {
  customer: [['customer.mobile', (c) => c.customer?.mobile, 'Put ECOCREW_CUSTOMER_MOBILE in ~/.ecocrew-qa/.env'], ['ECOCREW_CUSTOMER_OTP', (c, e) => e.ECOCREW_CUSTOMER_OTP, 'Put the shared test code in ~/.ecocrew-qa/.env']],
  executive: [['executive.mobile', (c) => c.executive?.mobile, 'Put ECOCREW_EXECUTIVE_MOBILE in ~/.ecocrew-qa/.env, or run ecocrew bootstrap --only executive'], ['ECOCREW_EXECUTIVE_PASSWORD', (c, e) => e.ECOCREW_EXECUTIVE_PASSWORD, 'Put the executive password in ~/.ecocrew-qa/.env']],
  manager: [['manager.mobile', (c) => c.manager?.mobile, 'Put ECOCREW_MANAGER_MOBILE in ~/.ecocrew-qa/.env, or run ecocrew bootstrap --only manager'], ['ECOCREW_MANAGER_PASSWORD', (c, e) => e.ECOCREW_MANAGER_PASSWORD, 'Put the manager password in ~/.ecocrew-qa/.env']]
}

const placeholdersOf = (chain) => new Set(placeholdersIn(chain).map((p) => p.id))

/**
 * The values a person must give before this chain runs: an input with no default, or one whose named default needs a config value
 * that is not set (customer.group). A value given for the run (intake, --set, --inputs) answers it. A chain with no `inputs:` keeps
 * the older rule: {{group}} with no customer.group is asked.
 */
function inputAsks(chain, config, inputs) {
  const declared = chain.inputs ?? []
  if (!declared.length) {
    return placeholdersOf(chain).has('group') && !config.customer?.group && inputs.group === undefined ? [NAMED_DEFAULTS.group.ask] : []
  }
  const asks = []
  for (const d of declared) {
    if (inputs[d.id] !== undefined) continue
    if (d.default === undefined) asks.push({ what: `input ${d.id}`, fix: `${d.question} Run ecocrew intake --id ${chain.id}, or pass --set ${d.id}=<value>` })
    else if (isNamedDefault(d.default)) {
      const named = NAMED_DEFAULTS[d.default.from]
      if (named?.ask && !named.fromConfig(config)) asks.push(named.ask)
    }
  }
  return asks
}

export function checkRequirements({ chains, config, env = process.env, hasSession = () => false, inputs = {} }) {
  const have = personaNames(config)
  return chains.map((chain) => {
    const missing = []
    const ask = []
    // every chain signs in as the Super Admin on the target admin: without either, nothing is ready
    if (!config.env?.adminUrl) missing.push({ what: 'ECOCREW_ADMIN_URL', fix: 'Put the admin URL in ~/.ecocrew-qa/.env, pass --url, or run ecocrew setup --url <adminUrl>' })
    if (!config.personas?.superAdmin?.email) missing.push({ what: 'ECOCREW_SUPERADMIN_EMAIL', fix: 'Put the Super Admin email in ~/.ecocrew-qa/.env, or run ecocrew setup --email <email>' })
    for (const p of chain.needs?.personas ?? []) {
      if (!have.includes(p)) missing.push({ what: `the ${p} login`, fix: p === 'subAdmin' ? 'Put ECOCREW_SUBADMIN_EMAIL and ECOCREW_SUBADMIN_ROLE in ~/.ecocrew-qa/.env, or run ecocrew bootstrap --only subadmin' : `Add personas.${p}.email to your config (ecocrew setup --login ${p}=<email>) to enable this chain`, optional: true })
      else if (!env[passwordVarFor(p)] && !hasSession(p)) missing.push({ what: passwordVarFor(p), fix: 'Put the password in your .env' })
    }
    const optionalOnly = missing.length > 0 && missing.every((m) => m.optional)
    for (const who of chain.needs?.phone ?? []) {
      for (const [what, present, fix] of PHONE[who] ?? []) if (!present(config, env)) missing.push({ what, fix })
    }
    if (chain.needs?.phone?.length && !config.device?.serial) { /* a single connected phone is picked automatically */ }
    ask.push(...inputAsks(chain, config, inputs))
    const status = missing.length === 0 ? 'ready' : optionalOnly ? 'skipped' : 'blocked'
    return { id: chain.id, status, missing, ask, mutates: !!chain.needs?.mutates }
  })
}

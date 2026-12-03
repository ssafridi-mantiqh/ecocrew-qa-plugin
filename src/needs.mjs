/**
 * The requirement gate: before a run, what each chain needs and what is missing. `skipped` = optional login not configured,
 * `blocked` = configured but something needed is absent, `ask` = a value a person must give (nothing is guessed).
 */
import { passwordVarFor, personaNames } from './config.mjs'

const PHONE = {
  customer: [['customer.mobile', (c) => c.customer?.mobile, 'Set customer.mobile in your config (ecocrew-qa init)'], ['ECOCREW_CUSTOMER_OTP', (c, e) => e.ECOCREW_CUSTOMER_OTP, 'Put the shared test code in your .env']],
  executive: [['executive.mobile', (c) => c.executive?.mobile, 'Set executive.mobile in your config'], ['ECOCREW_EXECUTIVE_PASSWORD', (c, e) => e.ECOCREW_EXECUTIVE_PASSWORD, 'Put the executive password in your .env']],
  manager: [['manager.mobile', (c) => c.manager?.mobile, 'Set manager.mobile in your config'], ['ECOCREW_MANAGER_PASSWORD', (c, e) => e.ECOCREW_MANAGER_PASSWORD, 'Put the manager password in your .env']]
}

const placeholdersOf = (chain) => new Set(JSON.stringify([chain.steps, chain.cleanup]).match(/\{\{\w+\}\}/g)?.map((p) => p.slice(2, -2)) ?? [])

export function checkRequirements({ chains, config, env = process.env, hasSession = () => false }) {
  const have = personaNames(config)
  return chains.map((chain) => {
    const missing = []
    const ask = []
    for (const p of chain.needs?.personas ?? []) {
      if (!have.includes(p)) missing.push({ what: `the ${p} login`, fix: `Add personas.${p}.email to your config (ecocrew-qa init) to enable this chain`, optional: true })
      else if (!env[passwordVarFor(p)] && !hasSession(p)) missing.push({ what: passwordVarFor(p), fix: 'Put the password in your .env' })
    }
    const optionalOnly = missing.length > 0 && missing.every((m) => m.optional)
    for (const who of chain.needs?.phone ?? []) {
      for (const [what, present, fix] of PHONE[who] ?? []) if (!present(config, env)) missing.push({ what, fix })
    }
    if (chain.needs?.phone?.length && !config.device?.serial) { /* a single connected phone is picked automatically */ }
    if (placeholdersOf(chain).has('group') && !config.customer?.group) ask.push({ what: 'customer.group', fix: "Name the service group the customer's address belongs to" })
    const status = missing.length === 0 ? 'ready' : optionalOnly ? 'skipped' : 'blocked'
    return { id: chain.id, status, missing, ask, mutates: !!chain.needs?.mutates }
  })
}

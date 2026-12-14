/** `ecocrew test <module>`: tester-friendly names for the chain selections, and the menu shown when no flow is given. */
import { selectChains } from './cli.mjs'
import { journeysOf, auditsOf } from './load.mjs'
import { selectForRunAll } from './runall.mjs'

/** The two phone order flows (they have their own step lists, not chains). */
export const ORDER_FLOWS = ['b2c', 'b2b']

/** Web flows: a name -> which chains it means. `module` or `tag` is what selectChains understands. */
export const WEB_FLOWS = Object.freeze({
  groups: { module: 'groups', about: 'Groups, slot limits, service days' },
  pincodes: { tag: 'serviceability', about: 'Serviceable pincodes (web only; --with-phone adds the User App checks)' },
  warehouses: { module: 'warehouses', about: 'Warehouses, stock, inward and outward' },
  settlements: { module: 'settlements', about: 'Expenses, NGO payments, referrals' },
  roles: { module: 'roles', about: 'Roles, sidebars and permissions' },
  faqs: { module: 'faqs', about: 'FAQs and FAQ categories' },
  'rzp-ledger': { module: 'rzp-ledger', about: 'Razorpay ledgers: balances and transactions' },
  drives: { module: 'drives', about: 'Drives in every city and their groups' },
  'festive-offers': { module: 'festive-offers', about: 'Festive offers: dates, values, status' },
  feeds: { module: 'feeds', about: 'Eco feeds: categories and their posts' },
  slots: { module: 'slots', about: 'Master time slots and the overrides that use them' },
  businesses: { module: 'businesses', about: 'Businesses: Active, Pending, Rejected and the profile' },
  users: { module: 'users', about: 'Users: cards, list and user details (pickups)' },
  'admin-users': { module: 'admin-users', about: 'Admin users: admins, their roles and Block state' },
  'rate-card': { module: 'rate-card', about: 'Rate card prices and categories' },
  ecostore: { tag: 'ecostore', about: 'Eco store orders and master data' },
  executives: { module: 'executives', about: 'Pickup executives and their forms' },
  orders: { module: 'orders', about: 'B2C pickup orders (web only; the full order is "ecocrew order b2c")' },
  'b2b-orders': { module: 'b2b-orders', about: 'B2B pickup lists, details and search' },
  dashboard: { module: 'dashboard', about: 'Dashboard figures and city scoping' },
  cities: { module: 'cities', about: 'Cities, their form and the city selector' },
  managers: { module: 'managers', about: 'Warehouse managers and their form' },
  stock: { module: 'stock', about: 'Warehouse stock, inward and outward details' },
  ngos: { module: 'ngos', about: 'NGOs and NGO payments' },
  configuration: { module: 'configuration', about: 'Master directory > Configuration' },
  'cancel-reasons': { module: 'cancel-reasons', about: 'Master directory > Cancellation reasons' },
  'customer-issues': { module: 'customer-issues', about: 'Hand-off to the Customer issues portal' },
  audit: { kind: 'audit', about: 'Whole-site page checks: titles, refresh, forms, filters, search, access (read-only)' }
})

const ABOUT = { b2c: 'B2C order, end to end (phone, changes sandbox data)', b2b: 'B2B business order, end to end (phone, changes sandbox data)', all: 'Every module\'s read-only journeys, no phone (the whole-site page checks are "audit")' }

/** Menu order. */
export const FLOW_NAMES = [...ORDER_FLOWS, ...Object.keys(WEB_FLOWS), 'all']

const isOneWebFlow = (name) => name === 'all' || Object.hasOwn(WEB_FLOWS, name)

/** The flow names in `dashboard,orders` (one run, one sign-in for several modules). */
export const splitFlows = (flow) => String(flow ?? '').split(',').map((f) => f.trim()).filter(Boolean)

/** A web flow, or a comma-separated list of them. */
export const isWebFlow = (name) => splitFlows(name).length > 0 && splitFlows(name).every(isOneWebFlow)

const valueOf = (argv, flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] ?? null : null)

/** Arguments for `run <web flow>` in the shape the chains handler uses. */
export function parseFlowArgs(argv) {
  const flow = argv[1]
  if (!isWebFlow(flow)) throw new Error(`Unknown flow "${flow}". Flows: ${FLOW_NAMES.join(', ')}`)
  return { action: 'run-flow', flow, module: null, tag: null, id: null, yes: argv.includes('--yes'), resume: valueOf(argv, '--resume'), withPhone: argv.includes('--with-phone'), withChanges: argv.includes('--with-changes') }
}

/**
 * The chains a web flow runs. Same rules as `chains run-all`: no phone and no data changes
 * unless --with-phone / --with-changes say so. `all` is run-all itself.
 */
export function chainsForFlow(chains, flow, opts = {}) {
  const names = splitFlows(flow)
  if (names.length < 2) return chainsForOneFlow(chains, names[0] ?? flow, opts) // "dashboard," or " dashboard " is one flow
  const unknown = names.filter((n) => !isOneWebFlow(n))
  if (unknown.length) throw new Error(`Unknown flow "${unknown.join(', ')}". Flows: ${FLOW_NAMES.join(', ')}`)
  const picked = new Map()
  for (const name of names) {
    let some = []
    try { some = chainsForOneFlow(chains, name, opts) } catch { /* a flow with nothing runnable is fine when another has chains */ }
    for (const c of some) picked.set(c.id, c)
  }
  if (!picked.size) throw new Error(`No chain of flows "${flow}" can run with these options (try --with-phone or --with-changes)`)
  return [...picked.values()]
}

function chainsForOneFlow(chains, flow, { withPhone = false, withChanges = false } = {}) {
  if (!isOneWebFlow(flow)) throw new Error(`Unknown flow "${flow}". Flows: ${FLOW_NAMES.join(', ')}`)
  // `all` is every module journey; the page-crawl audits are their own flow so a module run never crawls the site
  const base = flow === 'all' ? journeysOf(chains) : flow === 'audit' ? auditsOf(chains) : journeysOf(selectChains(chains, WEB_FLOWS[flow]))
  const picked = selectForRunAll(base, { withPhone, withChanges })
  if (!picked.length) throw new Error(`No chain of flow "${flow}" can run with these options (try --with-phone or --with-changes)`)
  return picked
}

/** The numbered menu. */
export function formatFlowMenu() {
  const rows = FLOW_NAMES.map((n, i) => `  ${String(i + 1).padStart(2)}. ${n.padEnd(15)} ${ABOUT[n] ?? WEB_FLOWS[n].about}`)
  return ['Which flow do you want to run?', ...rows].join('\n')
}

/** A typed menu answer (number or name) to a flow name, or null. */
export function pickFlow(answer) {
  const a = String(answer ?? '').trim().toLowerCase()
  if (FLOW_NAMES.includes(a)) return a
  return /^\d+$/.test(a) ? FLOW_NAMES[Number(a) - 1] ?? null : null
}

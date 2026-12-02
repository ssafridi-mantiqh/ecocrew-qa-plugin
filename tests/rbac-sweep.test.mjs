import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { routeKey, planRouteSweep, judgeRouteSweep, rbacRouteSweep } from '../src/chains/rbac.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'

const routes = { Dashboard: '/dashboard', 'Admin users': '/admin-users', Feeds: '/eco-feeds/feeds-category', Faqs: '/master-directory/faqs', 'Rate card': '/master-directory/rate-card/list-rate-card', 'Master directory': null }

test('routeKey ignores case, spaces and punctuation so FAQs matches Faqs and Rate card matches Ratecard', () => {
  assert.equal(routeKey('FAQs'), routeKey('Faqs'))
  assert.equal(routeKey('Rate card'), routeKey('Ratecard'))
})

test('planRouteSweep keeps only sidebar labels that have a known path, once each, in sidebar order', () => {
  const plan = planRouteSweep(['Dashboard', 'Master directory', 'FAQs', 'Feeds', 'FAQs', 'Mystery'], routes)
  assert.deepEqual(plan, [{ label: 'Dashboard', path: '/dashboard' }, { label: 'FAQs', path: '/master-directory/faqs' }, { label: 'Feeds', path: '/eco-feeds/feeds-category' }])
})

test('judgeRouteSweep passes when allowed pages load and the others are blocked', () => {
  const plan = [{ label: 'Dashboard', path: '/d' }, { label: 'Feeds', path: '/f' }]
  assert.deepEqual(judgeRouteSweep(plan, { '/d': 'loads', '/f': 'blocked' }, ['Dashboard']), [])
})

test('judgeRouteSweep names a page the role should not reach but loads (leak) and a page it should reach but is blocked', () => {
  const plan = [{ label: 'Dashboard', path: '/d' }, { label: 'Feeds', path: '/f' }]
  const out = judgeRouteSweep(plan, { '/d': 'blocked', '/f': 'loads' }, ['Dashboard'])
  assert.deepEqual(out, ['BLOCKED but allowed: Dashboard (/d)', 'LOADS but not allowed: Feeds (/f)'])
})

test('judgeRouteSweep reports a signed-out probe as a problem instead of counting it as blocked', () => {
  const out = judgeRouteSweep([{ label: 'Feeds', path: '/f' }], { '/f': 'signed-out' }, [])
  assert.deepEqual(out, ['SIGNED OUT while probing: Feeds (/f)'])
})

test('rbacRouteSweep probes every planned path as the sub-admin and returns the mismatches', async () => {
  const probed = []
  const sup = { persona: 'superAdmin' }
  const sub = { persona: 'subAdmin' }
  const out = await rbacRouteSweep({
    readUniverse: async () => ['Dashboard', 'Feeds'],
    readAllowed: async () => ['Dashboard'],
    probe: async (path) => { probed.push(path); return path === '/f' ? 'loads' : 'loads' },
    routes, sup, sub
  })
  assert.deepEqual(probed, ['/dashboard', '/eco-feeds/feeds-category'])
  assert.deepEqual(out, ['LOADS but not allowed: Feeds (/eco-feeds/feeds-category)'])
})

test('the RBAC sweep chain ships and validates against the real vocabulary', () => {
  const chains = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY)
  assert.ok(chains.some((c) => c.id === 'rbac-every-module-route'))
})

test('rbacRouteSweep reports how many routes it probed and how many the role allows, through the log callback', async () => {
  const lines = []
  await rbacRouteSweep({
    readUniverse: async () => ['Dashboard', 'Feeds', 'Admin users'],
    readAllowed: async () => ['Dashboard'],
    probe: async (p) => (p === '/dashboard' ? 'loads' : 'blocked'),
    routes, log: (m) => lines.push(m)
  })
  assert.deepEqual(lines, ['RBAC sweep: probed 3 routes (1 allowed, 2 should be blocked)'])
})

test('judgeRouteSweep reports a page that did not load (timeout) instead of guessing it was blocked', () => {
  assert.deepEqual(judgeRouteSweep([{ label: 'Feeds', path: '/f' }], { '/f': 'timeout' }, []), ['DID NOT LOAD (timeout): Feeds (/f)'])
})

import { filterPathsByRole } from '../src/chains/rbac.mjs'

test('filterPathsByRole keeps only the paths whose module the role allows, and reports the skipped ones', () => {
  const routes = { 'Payment modes': '/pm', NGOs: '/ngos', Configuration: '/cfg', 'Executive comments': '/ec' }
  const out = filterPathsByRole(['/pm', '/ngos', '/cfg', '/unknown'], routes, ['Configuration', 'Payment mode'])
  assert.deepEqual(out.kept, ['/cfg'])
  assert.deepEqual(out.skipped, ['/pm', '/ngos', '/unknown'])
})

test('filterPathsByRole matches labels the way the sweep does (case and spaces ignored, aliases via the sidebar label)', () => {
  const routes = { 'Rate card': '/rc', Faqs: '/faq' }
  assert.deepEqual(filterPathsByRole(['/rc', '/faq'], routes, ['Rate card', 'FAQs']).kept, ['/rc', '/faq'])
})

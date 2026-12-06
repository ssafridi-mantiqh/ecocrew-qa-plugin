import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { readNgoDirectory, readNgoPaymentList, judgeNgoContacts } from '../src/admin/ngos.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { runChains } from '../src/chains/run.mjs'
import { loadConfig } from '../src/config.mjs'
import { createRunState } from '../src/state.mjs'

const MASTER = [['1', 'Alpha Trust', '9000000001', 'a@x.org', 'Kadapa', 'ON', ''], ['2', 'Beta Trust', '9000000002', 'b@x.org', 'Kadapa', 'OFF', '']]
const PAYMENTS = [['1', 'Alpha Trust', '0', '100', '9000000001', 'A@x.org', '']]
function session(master = MASTER, payments = PAYMENTS) {
  let path = ''
  return {
    ensureLoggedIn: async () => {}, ensureCity: async () => {}, goto: async (p) => { path = p },
    page: { waitForSelector: async () => {}, waitForTimeout: async () => {}, evaluate: async () => (path.includes('NGO-payments') ? payments : master) }
  }
}

test('the readers map each screen\'s columns', async () => {
  assert.deepEqual(await readNgoDirectory(session()), [
    { name: 'Alpha Trust', mobile: '9000000001', email: 'a@x.org', visible: true }, { name: 'Beta Trust', mobile: '9000000002', email: 'b@x.org', visible: false }])
  assert.deepEqual(await readNgoPaymentList(session()), [{ name: 'Alpha Trust', mobile: '9000000001', email: 'A@x.org' }])
})

test('judgeNgoContacts ignores case, names each mismatch, and skips an NGO the directory lacks (another check owns that)', () => {
  const d = [{ name: 'Alpha Trust', mobile: '1', email: 'a@x.org' }]
  assert.deepEqual(judgeNgoContacts(d, [{ name: 'alpha trust', mobile: '1', email: 'A@X.ORG' }]), [])
  assert.match(judgeNgoContacts(d, [{ name: 'Alpha Trust', mobile: '2', email: 'z@x.org' }]).join(';'), /mobile is 1.*and 2.*email is a@x\.org.*and z@x\.org/)
  assert.deepEqual(judgeNgoContacts(d, [{ name: 'Ghost', mobile: '9', email: 'g' }]), [])
})

async function run(master, payments) {
  const config = loadConfig(undefined, {}); config.city.name = 'Kadapa'
  const s = session(master, payments)
  const ctx = { config, state: createRunState(config), sessions: { superAdmin: s }, secrets: [], env: {}, runDir: '/tmp/x', log: () => {}, confirm: async () => true }
  const chain = loadChains(fileURLToPath(new URL('../chains/', import.meta.url)), VOCABULARY).find((x) => x.id === 'ngo-directory-matches-payments')
  assert.equal(chain.kind, 'journey'); assert.equal(chain.needs.mutates, false)
  await runChains(ctx, [chain], VOCABULARY)
  return ctx.state.steps
}

test('the NGO journey passes when the screens agree (a hidden NGO may be absent from payments)', async () => {
  const steps = await run(MASTER, PAYMENTS)
  assert.ok(steps.every((x) => x.status === 'pass'), JSON.stringify(steps.map((x) => [x.id, x.status, x.detail])))
})

test('the NGO journey fails naming a missing visible NGO, an unknown payment row, or a contact mismatch', async () => {
  const missing = await run(MASTER, [])
  assert.match(missing.find((x) => x.status === 'fail').detail, /visible NGO in Master directory is missing from NGO payments/)
  const unknown = await run(MASTER, [...PAYMENTS, ['2', 'Ghost Trust', '0', '0', '9', 'g@x.org', '']])
  assert.match(unknown.find((x) => x.status === 'fail').detail, /lists an NGO that Master directory does not have/)
  const contact = await run(MASTER, [['1', 'Alpha Trust', '0', '100', '9999999999', 'a@x.org', '']])
  assert.match(contact.find((x) => x.status === 'fail').detail, /mobile or email differs/)
})

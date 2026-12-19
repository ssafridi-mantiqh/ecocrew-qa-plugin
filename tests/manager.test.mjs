import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { makeManagerData, findManager, firstWarehouseArea, warehouseManagers, judgeManagerRow, judgeWarehouseShowsManager, blockManager } from '../src/admin/manager.mjs'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { loadChains } from '../src/chains/load.mjs'
import { runChains } from '../src/chains/run.mjs'
import { loadConfig } from '../src/config.mjs'
import { createRunState } from '../src/state.mjs'

// Warehouse tab rows: Sl No., Area, City, Pincode, Manager, Actions. Manager tab rows: Sl No., Name, Mobile, Warehouse, Status, Expense Admin, Actions.
const WAREHOUSES = [[['1', 'Alpha Warehouse', 'Kadapa', '516001', 'Old Manager', 'View Block']], [['2', 'Beta Warehouse', 'Kadapa', '516002', 'QA-x-Manager, Other', 'View Block']]]
const MANAGERS = [[['1', 'Old Manager', '9000000002', 'Alpha Warehouse', 'Active', 'OFF', 'Block']], [['2', 'QA-x-Manager', '9000012345', 'Beta Warehouse', 'Active', 'OFF', 'Block']]]

function fake() {
  const clicked = []
  let tab = 'Warehouse'; let pageNo = 0; let popover = true
  const s = {
    goto: async () => { pageNo = 0 }, ensureCity: async () => {},
    page: {
      waitForSelector: async () => {}, waitForTimeout: async () => {},
      locator: (sel, o) => {
        if (sel === '.ant-tabs-tab') return { first: () => ({ click: async () => { tab = String(o.hasText).includes('Manager') ? 'Manager' : 'Warehouse'; pageNo = 0 } }) }
        return { getByRole: () => ({ count: async () => (popover ? 1 : 0), first: () => ({ click: async () => clicked.push(`${sel}>Yes`) }) }) }
      },
      evaluate: async (fn, arg) => {
        const rows = tab === 'Manager' ? MANAGERS : WAREHOUSES
        if (fn.name === 'CLICK_NEXT') { if (pageNo < rows.length - 1) { pageNo++; return true } return false }
        if (fn.name === 'ROWS') return rows[pageNo]
        if (fn.name === 'CLICK_BLOCK') { clicked.push(`block:${arg}`); return MANAGERS.flat().some((r) => r[2] === arg) }
        return null
      }
    }
  }
  return { s, clicked, noPopover: () => { popover = false } }
}

const ENTERED = { managerName: 'QA-x-Manager', mobile: '9000012345' }

test('makeManagerData names the manager QA-<run>-Manager with a 90000 mobile', () => {
  const d = makeManagerData('run-1-abc123', { city: 'Kadapa' })
  assert.equal(d.managerName, 'QA-abc123-Manager')
  assert.match(d.mobile, /^90000\d{5}$/)
})

test('the readers look through every page of each tab', async () => {
  const { s } = fake()
  assert.equal(await firstWarehouseArea(s), 'Alpha Warehouse')
  assert.deepEqual(await findManager(s, '9000012345'), { name: 'QA-x-Manager', mobile: '9000012345', warehouse: 'Beta Warehouse', status: 'Active', actions: 'Block' })
  assert.equal(await findManager(s, '9111111111'), null)
  assert.equal(await warehouseManagers(s, 'Beta Warehouse'), 'QA-x-Manager, Other')
  assert.equal(await warehouseManagers(s, 'Nowhere'), null)
})

test('judgeManagerRow names every field that differs', () => {
  const row = { name: 'QA-x-Manager', mobile: '9000012345', warehouse: 'Beta Warehouse', status: 'Active', actions: 'Block' }
  assert.deepEqual(judgeManagerRow(ENTERED, 'Beta Warehouse', row), [])
  assert.deepEqual(judgeManagerRow(ENTERED, 'Beta Warehouse', null), ['The new manager is not in the Manager tab'])
  const bad = judgeManagerRow(ENTERED, 'Alpha Warehouse', { ...row, name: 'x', mobile: '1', status: '' }).join(';')
  assert.match(bad, /Manager name:.*Mobile:.*Assigned warehouse:.*no status/)
})

test('judgeWarehouseShowsManager passes only when the warehouse row names the manager', () => {
  assert.deepEqual(judgeWarehouseShowsManager('QA-x-Manager', 'Beta Warehouse', 'QA-x-Manager, Other'), [])
  assert.match(judgeWarehouseShowsManager('QA-x-Manager', 'Alpha Warehouse', 'Old Manager')[0], /does not name the new manager/)
  assert.match(judgeWarehouseShowsManager('QA-x-Manager', 'Gone', null)[0], /not in the Warehouse tab/)
})

test('blockManager presses the row Block, confirms a popover when there is one, and fails for a missing mobile', async () => {
  const f = fake()
  await blockManager(f.s, '9000012345')
  assert.ok(f.clicked.includes('block:9000012345') && f.clicked.includes('.ant-popconfirm>Yes'))
  const g = fake(); g.noPopover()
  await blockManager(g.s, '9000012345')
  assert.deepEqual(g.clicked, ['block:9000012345'])
  await assert.rejects(blockManager(fake().s, '9111111111'), /No manager with mobile 9111111111/)
})

test('block-created-manager blocks once even when it runs twice, and does nothing when none was created', async () => {
  const { s, clicked } = fake()
  const ctx = { transient: { manager: { ...ENTERED, warehouse: 'Beta Warehouse' } } }
  assert.deepEqual(await VOCABULARY['block-created-manager'](ctx, {}, { session: s }), ['blocked'])
  assert.deepEqual(await VOCABULARY['block-created-manager'](ctx, {}, { session: s }), ['already blocked'])
  assert.equal(clicked.filter((c) => c === 'block:9000012345').length, 1)
  assert.deepEqual(await VOCABULARY['block-created-manager']({}, {}, { session: s }), ['nothing to block'])
})

const chainsDir = fileURLToPath(new URL('../chains/', import.meta.url))
const chain = () => loadChains(chainsDir, VOCABULARY).find((x) => x.id === 'manager-appears-in-warehouse-and-blocks')

test('the manager journey ships web-only, cleans up by blocking and checks list, warehouse and Block', () => {
  const c = chain()
  assert.equal(c.kind, 'journey')
  assert.equal(c.needs.mutates, true)
  assert.equal(c.needs.phone, undefined)
  assert.ok(c.leaves)
  assert.equal(c.cleanup[0].do, 'block-created-manager')
  assert.deepEqual(c.steps.filter((x) => x.expect).map((x) => x.expect), ['same-items', 'empty', 'empty', 'differs'])
})

async function run(overrides) {
  const config = loadConfig(undefined, {}); config.city.name = 'Kadapa'
  const ctx = { config, state: createRunState(config), sessions: { superAdmin: { ensureCity: async () => {} } }, secrets: [], env: {}, runDir: '/tmp/x', log: () => {}, confirm: async () => true }
  const calls = []
  const vocab = {
    'create-manager': async () => ['QA-x-Manager'], 'find-created-manager': async () => ['QA-x-Manager'],
    'check-created-manager-row': async () => [], 'check-warehouse-lists-created-manager': async () => [],
    'read-created-manager-state': async () => ['Active | Block'],
    'block-created-manager': async () => { calls.push('block'); return ['blocked'] }, ...overrides
  }
  await runChains(ctx, [chain()], vocab)
  return { steps: ctx.state.steps, calls }
}

test('the journey passes when everything agrees and Block changes the row, and cleanup still blocks', async () => {
  let n = 0
  const { steps, calls } = await run({ 'read-created-manager-state': async () => [n++ === 0 ? 'Active | Block' : 'Blocked | Unblock'] })
  assert.ok(steps.every((x) => x.status === 'pass'), JSON.stringify(steps.map((x) => [x.id, x.status])))
  assert.deepEqual(calls, ['block', 'block'])
})

test('the journey fails with a clear reason when the warehouse omits the manager or Block changes nothing; cleanup still runs', async () => {
  const a = await run({ 'check-warehouse-lists-created-manager': async () => ['row does not name the manager'] })
  assert.match(a.steps.find((x) => x.status === 'fail').detail, /Warehouse tab does not show the new manager.*row does not name/s)
  assert.equal(a.calls.at(-1), 'block')
  const b = await run({})
  assert.match(b.steps.find((x) => x.status === 'fail').detail, /Pressing Block did not change the manager's row/)
})

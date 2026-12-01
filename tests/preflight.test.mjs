import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { decidePreflight, classifyUserAppScreen, parseCalendarCells } from '../src/preflight.mjs'
import { pickSerial, browserLaunchOptions } from '../src/runtime.mjs'

const healthy = {
  cityOk: true,
  warehouseActive: true,
  groupHasLimit: true,
  executiveExists: true,
  adminOngoingForCustomer: 0,
  userAppScreen: 'home-with-raise-request'
}
const node = (text) => ({ attributes: { text }, children: [] })
const tree = (...texts) => ({ attributes: {}, children: texts.map(node) })

test("home-with-track-pickup → userApp 'needs-closeout' with the exact warning", () => {
  const r = decidePreflight({ ...healthy, userAppScreen: 'home-with-track-pickup' })
  assert.equal(r.userApp, 'needs-closeout')
  assert.ok(r.warnings.includes('Finish the earlier order in the User App (tip and rating) before placing a new one'))
  assert.deepEqual(r.blocking, [])
})

test("login screen → userApp 'needs-login', no blocking entry", () => {
  const r = decidePreflight({ ...healthy, userAppScreen: 'login' })
  assert.equal(r.userApp, 'needs-login')
  assert.deepEqual(r.blocking, [])
})

test('adminOngoingForCustomer 1 → blocking says the order is still open in admin Ongoing', () => {
  const r = decidePreflight({ ...healthy, adminOngoingForCustomer: 1 })
  assert.ok(r.blocking.includes('An order for this customer is still open in admin Ongoing'))
})

test('groupHasLimit false → blocking says no slot limit above 0', () => {
  const r = decidePreflight({ ...healthy, groupHasLimit: false })
  assert.ok(r.blocking.includes('No slot limit above 0 for the target date in this city'))
})

test('cityOk false → blocking says the selected city does not match', () => {
  const r = decidePreflight({ ...healthy, cityOk: false })
  assert.ok(r.blocking.includes('Selected city does not match the configured city'))
})

test('an inactive warehouse and a missing executive each block', () => {
  const r = decidePreflight({ ...healthy, warehouseActive: false, executiveExists: false })
  assert.ok(r.blocking.includes('No active warehouse found in this city'))
  assert.ok(r.blocking.includes('The configured pickup executive was not found in this city'))
})

test("all facts healthy with home-with-raise-request → blocking [] and userApp 'ready'", () => {
  assert.deepEqual(decidePreflight(healthy), { blocking: [], warnings: [], userApp: 'ready' })
})

test("an unexpected User App screen → userApp 'unknown' with a warning", () => {
  const r = decidePreflight({ ...healthy, userAppScreen: 'other' })
  assert.equal(r.userApp, 'unknown')
  assert.equal(r.warnings.length, 1)
})

test('classifyUserAppScreen recognises the login screen from the real hierarchy fixture', () => {
  const h = JSON.parse(readFileSync(new URL('./fixtures/hierarchy-user-login.json', import.meta.url), 'utf8'))
  assert.equal(classifyUserAppScreen(h), 'login')
})

test('classifyUserAppScreen: Raise Request, Track Pickup, both, neither', () => {
  assert.equal(classifyUserAppScreen(tree('Refer and Earn', 'Raise Request')), 'home-with-raise-request')
  assert.equal(classifyUserAppScreen(tree('Refer and Earn', 'Track Pickup')), 'home-with-track-pickup')
  assert.equal(classifyUserAppScreen(tree('Raise Request', 'Track Pickup')), 'home-with-track-pickup')
  assert.equal(classifyUserAppScreen(tree('Pickup Details')), 'other')
})

test('parseCalendarCells reads the day and the largest "/ limit" from calendar cell text; cells without a limit are skipped', () => {
  assert.deepEqual(parseCalendarCells(['01 2 0 / 20', '02 0 0 / 20', '03', '04 1 5 / 50 3 / 0']), [
    { day: 1, limit: 20 },
    { day: 2, limit: 20 },
    { day: 4, limit: 50 }
  ])
})

test('pickSerial picks the only ready device, honours a configured serial, and explains otherwise', () => {
  assert.equal(pickSerial([{ serial: 'A', state: 'device' }], null), 'A')
  assert.equal(pickSerial([{ serial: 'A', state: 'device' }, { serial: 'B', state: 'device' }], 'B'), 'B')
  assert.throws(() => pickSerial([], null), /No phone connected/)
  assert.throws(() => pickSerial([{ serial: 'A', state: 'device' }, { serial: 'B', state: 'device' }], null), /Set device.serial/)
})

test('browserLaunchOptions opens a visible, slightly slowed Chrome window unless showBrowser is false', () => {
  assert.deepEqual(browserLaunchOptions({ run: { showBrowser: true } }), { channel: 'chrome', headless: false, slowMo: 150 })
  assert.deepEqual(browserLaunchOptions({ run: { showBrowser: false } }), { channel: 'chrome', headless: true })
})

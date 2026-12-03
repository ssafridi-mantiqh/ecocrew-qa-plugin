import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseUiDump, findNode, describeScreen, dumpScreen, tapNode } from '../src/adb_ui.mjs'

const XML = readFileSync(new URL('./fixtures/uidump.xml', import.meta.url), 'utf8')

test('parseUiDump reads text, ids, descriptions, clickability and bounds, ignoring the trailing adb message', () => {
  const nodes = parseUiDump(XML)
  const login = nodes.find((n) => n.text === 'Login')
  assert.deepEqual(login.bounds, { x1: 100, y1: 200, x2: 500, y2: 280 })
  assert.deepEqual(login.center, { x: 300, y: 240 })
  const btn = nodes.find((n) => n.resourceId === 'ecocrew.loginSubmitBtn')
  assert.equal(btn.text, 'Sign & go')
  assert.equal(btn.clickable, true)
  assert.equal(btn.contentDesc, 'Submit')
})

test('findNode matches by exact text, regex, resource id or content description', () => {
  const nodes = parseUiDump(XML)
  assert.equal(findNode(nodes, { text: 'Login' }).resourceId, 'ecocrew.loginTitle')
  assert.equal(findNode(nodes, { text: /sign/i }).resourceId, 'ecocrew.loginSubmitBtn')
  assert.equal(findNode(nodes, { id: 'ecocrew.loginSubmitBtn' }).text, 'Sign & go')
  assert.equal(findNode(nodes, { desc: 'Close' }).center.x, 950)
  assert.equal(findNode(nodes, { text: 'Nope' }), null)
})

test('describeScreen lists what a person can see and tap, in reading order, as plain lines', () => {
  const lines = describeScreen(parseUiDump(XML), { width: 1080, height: 2400 })
  assert.ok(lines.some((l) => /Login/.test(l)))
  assert.ok(lines.some((l) => /Sign & go.*tap/i.test(l)))
  assert.ok(lines.some((l) => /Close.*tap/i.test(l)))
})

test('dumpScreen runs uiautomator through adb exec-out and parses the answer; failure says what to check', async () => {
  const calls = []
  const exec = async (cmd, args) => { calls.push([cmd, ...args].join(' ')); return { stdout: XML, code: 0 } }
  const nodes = await dumpScreen({ exec, serial: 'S1' })
  assert.equal(calls[0], 'adb -s S1 exec-out uiautomator dump /dev/tty')
  assert.ok(nodes.length >= 3)
  await assert.rejects(() => dumpScreen({ exec: async () => ({ stdout: 'error: device offline', code: 1 }), serial: 'S1' }), /phone|device|USB/i)
})

test('tapNode taps the centre of the node', async () => {
  const calls = []
  await tapNode({ exec: async (c, a) => { calls.push([c, ...a].join(' ')); return { stdout: '', code: 0 } }, serial: 'S1', node: parseUiDump(XML)[2] })
  assert.equal(calls[0], 'adb -s S1 shell input tap 540 1060')
})

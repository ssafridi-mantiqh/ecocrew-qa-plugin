import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeConfirm, hasTerminal } from '../src/confirm.mjs'

delete process.env.ECOCREW_NON_INTERACTIVE // an agent may have it set while running the tests

const rlSaying = (answer) => ({ question: async () => answer })
const rlThrowing = (code) => ({ question: async () => { throw Object.assign(new Error('readline was closed'), { code }) } })

test('makeConfirm says yes to y or yes, in any case, and no to anything else', async () => {
  for (const a of ['y', 'Y', 'yes', 'YES']) assert.equal(await makeConfirm({ rl: rlSaying(a), yes: false })('go?'), true, a)
  for (const a of ['n', 'no', '', 'maybe']) assert.equal(await makeConfirm({ rl: rlSaying(a), yes: false })('go?'), false, a)
})

test('makeConfirm with yes:true never asks', async () => {
  const rl = { question: async () => { throw new Error('must not ask') } }
  assert.equal(await makeConfirm({ rl, yes: true })('go?'), true)
})

test('makeConfirm treats closed input as "no" instead of crashing, so nothing changes without an answer', async () => {
  assert.equal(await makeConfirm({ rl: rlThrowing('ERR_USE_AFTER_CLOSE'), yes: false })('go?'), false)
  assert.equal(await makeConfirm({ rl: rlThrowing('ABORT_ERR'), yes: false })('go?'), false)
})

test('makeConfirm does not hide unrelated errors', async () => {
  await assert.rejects(makeConfirm({ rl: rlThrowing('EOTHER'), yes: false })('go?'), /readline was closed/)
})

test('ECOCREW_NON_INTERACTIVE=1 means no terminal even on a PTY, and an unanswered question is "no" unless --yes was given', async () => {
  const pty = { isTTY: true }
  assert.equal(hasTerminal({ env: {}, stdin: pty }), true)
  assert.equal(hasTerminal({ env: {}, stdin: {} }), false)
  assert.equal(hasTerminal({ env: { ECOCREW_NON_INTERACTIVE: '1' }, stdin: pty }), false)
  const rl = { question: async () => { throw new Error('must not ask') } }
  process.env.ECOCREW_NON_INTERACTIVE = '1'
  try {
    assert.equal(await makeConfirm({ rl, yes: false })('go?'), false)
    assert.equal(await makeConfirm({ rl, yes: true })('go?'), true)
  } finally { delete process.env.ECOCREW_NON_INTERACTIVE }
})

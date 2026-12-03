import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VOCABULARY } from '../src/chains/vocabulary.mjs'
import { createGates } from '../src/human-gate.mjs'

const ctx = (gates) => ({ config: { city: { name: 'Anywhere' } }, state: { runId: 'run-1' }, secrets: [], gates })

test('create-executive never uploads an ID proof unasked: it stops at an upload gate before touching the form', async () => {
  let touched = false
  const session = new Proxy({}, { get() { touched = true; throw new Error('the form must not be touched') } })
  await assert.rejects(() => VOCABULARY['create-executive'](ctx(undefined), {}, { session, stepId: 'new-executive-to-login:2' }), (e) => {
    assert.equal(e.code, 'NEEDS_HUMAN')
    assert.equal(e.gate.id, 'new-executive-to-login:2:upload')
    assert.match(e.gate.willDo, /id-proof\.png/)
    return true
  })
  assert.equal(touched, false)
})

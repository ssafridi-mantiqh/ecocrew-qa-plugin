import { test } from 'node:test'
import assert from 'node:assert/strict'
import { b2cSteps } from '../src/steps/b2c.mjs'
import { humanHelp } from '../src/hints.mjs'

test('every step has plain-language help for a person when it fails', () => {
  for (const s of b2cSteps) {
    const lines = humanHelp(s.id, 'run-1')
    assert.ok(Array.isArray(lines) && lines.length >= 2, `${s.id} has no help`)
    assert.ok(lines.every((l) => typeof l === 'string' && l.length > 10))
  }
})

test('the help ends with the exact command to continue the run', () => {
  const lines = humanHelp('assign', 'run-20261201-abc')
  assert.match(lines.at(-1), /ecocrew-qa run b2c --resume run-20261201-abc/)
})

test('an unknown step still gets the generic help', () => {
  assert.ok(humanHelp('something-new', 'r').length >= 2)
})

test('help for a chain step tells the tester to run the chain again, not to resume an order run', () => {
  const lines = humanHelp('role-to-visible-modules:3', 'run-9')
  assert.match(lines.at(-1), /ecocrew-qa chains run --id role-to-visible-modules --yes/)
  assert.ok(!lines.some((l) => /b2c --resume/.test(l)))
  assert.ok(!lines.some((l) => /how far the order got/.test(l)))
})

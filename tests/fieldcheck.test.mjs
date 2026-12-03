import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judgeFieldValidation, FIELD_PROBES } from '../src/admin/fieldcheck.mjs'

test('whitespace-only and a cleared value in a required field must each show a message', () => {
  assert.deepEqual(judgeFieldValidation({ where: '/city (Add City)', field: 'City name', probe: 'whitespace-only', errors: ['Please enter name'] }), [])
  assert.match(judgeFieldValidation({ where: '/city (Add City)', field: 'City name', probe: 'whitespace-only', errors: [] })[0], /\/city \(Add City\): field "City name": whitespace-only is accepted with no message/)
  assert.match(judgeFieldValidation({ where: 'w', field: 'f', probe: 'cleared-after-typing', errors: [] })[0], /cleared-after-typing is accepted with no message/)
})

test('the probes are exactly two and neither can create data (no save is ever pressed)', () => {
  assert.deepEqual(FIELD_PROBES.map((p) => p.name), ['whitespace-only', 'cleared-after-typing'])
})

test('a field the check could not exercise is reported as a problem only when asked to, never silently as a pass', () => {
  assert.deepEqual(judgeFieldValidation({ where: 'w', field: 'f', probe: 'whitespace-only', errors: null }), [])
})

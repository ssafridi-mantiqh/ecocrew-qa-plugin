import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseEnvText, loadEnvInto } from '../src/envfile.mjs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('a # inside or at the start of a value is kept; only whole-line # is a comment', () => {
  const e = parseEnvText('# note\nA=#abc#def\nB="quoted # value"\nexport C=plain\n\nbad line\nD=\n')
  assert.deepEqual(e, { A: '#abc#def', B: 'quoted # value', C: 'plain', D: '' })
})

test('loadEnvInto does not override variables that are already set', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'env-')), '.env')
  writeFileSync(f, 'X=1\nY=2\n')
  const env = { X: 'keep' }
  loadEnvInto(f, env)
  assert.deepEqual(env, { X: 'keep', Y: '2' })
})

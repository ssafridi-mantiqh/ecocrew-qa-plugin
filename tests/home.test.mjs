import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveHome, writePrivateFile } from '../src/home.mjs'

const tmp = () => mkdtempSync(join(tmpdir(), 'eco-home-'))

test('ECOCREW_QA_HOME overrides everything', () => {
  const h = resolveHome({ env: { ECOCREW_QA_HOME: '/x/home' }, cwd: tmp(), homedir: '/u' })
  assert.equal(h.root, '/x/home')
  assert.equal(h.configPath(), '/x/home/ecocrew.qa.config.json')
  assert.equal(h.envPath(), '/x/home/.env')
  assert.equal(h.runsDir(), '/x/home/runs')
  assert.equal(h.sessionsDir(), '/x/home/sessions')
  assert.equal(h.feedbackDir(), '/x/home/feedback-bundles')
})

test('a config in the current folder does not change the home (only ECOCREW_QA_HOME does)', () => {
  const cwd = tmp()
  writeFileSync(join(cwd, 'ecocrew.qa.config.json'), '{}')
  const h = resolveHome({ env: {}, cwd, homedir: '/u' })
  assert.equal(h.root, '/u/.ecocrew-qa')
  assert.equal(resolveHome({ env: { ECOCREW_QA_HOME: cwd }, cwd, homedir: '/u' }).runsDir(), join(cwd, 'runs'))
})

test('default home is ~/.ecocrew-qa', () => {
  const h = resolveHome({ env: {}, cwd: tmp(), homedir: '/u' })
  assert.equal(h.root, '/u/.ecocrew-qa')
})

test('ECOCREW_QA_CONFIG still points at an explicit config file', () => {
  const h = resolveHome({ env: { ECOCREW_QA_CONFIG: '/a/b.json' }, cwd: tmp(), homedir: '/u' })
  assert.equal(h.configPath(), '/a/b.json')
})

test('writePrivateFile creates parent folders and mode 0600', () => {
  const p = join(tmp(), 'sessions', 'a.json')
  writePrivateFile(p, '{"cookies":[]}')
  assert.equal(statSync(p).mode & 0o777, 0o600)
})

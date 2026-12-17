import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const skill = () => readFileSync(new URL('../skills/ecocrew-qa/SKILL.md', import.meta.url), 'utf8')
const readme = () => readFileSync(new URL('../README.md', import.meta.url), 'utf8')

test('SKILL.md has front matter with a name and a description', () => {
  const m = /^---\nname: ([^\n]+)\ndescription: ([^\n]+)\n---\n/.exec(skill())
  assert.ok(m, 'front matter missing')
  assert.equal(m[1].trim(), 'ecocrew-qa')
  assert.match(m[2], /^Use when/)
})

test('SKILL.md tells the agent how to start, to confirm before changes, and how to read Artemis bounds', () => {
  const t = skill()
  assert.match(t, /ecocrew check/)
  assert.match(t, /ecocrew order b2c/)
  assert.match(t, /confirm/i)
  assert.match(t, /0[–-]1000/)
  assert.match(t, /mobile_get_device_state/)
  assert.match(t, /never .*Back/i)
})

test('SKILL.md and the rules pass --save-bugs on runs: an agent shell may be a PTY, where the run would wait for an answer', () => {
  const rules = readFileSync(new URL('../rules/AGENTS.md', import.meta.url), 'utf8')
  for (const t of [skill(), rules]) {
    assert.match(t, /always .*--save-bugs/i)
    assert.match(t, /ecocrew test <module> --url <adminUrl> --save-bugs/)
    assert.match(t, /ecocrew audit --url <adminUrl> --save-bugs/)
  }
})

test('SKILL.md and README.md never contain a password, an OTP value or a token', () => {
  for (const t of [skill(), readme()]) {
    assert.ok(!/ECOCREW_[A-Z_]+=\S+/.test(t), 'an ECOCREW_* variable is assigned a value')
    assert.ok(!t.includes(['fake', 'secret', 'prefix'].join('-')))
    assert.ok(!/token=[A-Za-z0-9]/.test(t))
    assert.ok(!/\b1234\b/.test(t))
  }
})

test('README lists every command and every environment variable by name', () => {
  const t = readme()
  for (const c of ['ecocrew setup', 'ecocrew check', 'ecocrew check b2c', 'ecocrew order b2c']) assert.ok(t.includes(c), c)
  for (const v of ['ECOCREW_SUPERADMIN_PASSWORD', 'ECOCREW_SUBADMIN_PASSWORD', 'ECOCREW_CUSTOMER_OTP', 'ECOCREW_EXECUTIVE_PASSWORD', 'ECOCREW_MANAGER_PASSWORD', 'MAESTRO_BIN']) assert.ok(t.includes(v), v)
  assert.match(t, /2\.13\.0/)
})

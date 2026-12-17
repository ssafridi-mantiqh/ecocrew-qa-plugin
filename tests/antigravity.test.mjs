import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

// Keys of https://antigravity.google/schemas/v1/plugin.json (additionalProperties: false; checked 2026-12-04).
const ALLOWED = ['$schema', 'name', 'displayName', 'display_name', 'description', 'version', 'disabled', 'logo', 'suggestedPrompts', 'suggested_prompts', 'skills', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions']

test('plugin.json only uses keys the Antigravity schema knows, with a kebab-case name and at most 3 prompts', () => {
  const m = JSON.parse(readFileSync('plugin.json', 'utf8'))
  assert.deepEqual(Object.keys(m).filter((k) => !ALLOWED.includes(k)), [])
  assert.match(m.name, /^[a-z0-9]+(-[a-z0-9]+)*$/)
  assert.ok(m.suggestedPrompts.length >= 1 && m.suggestedPrompts.length <= 3)
  if (m.logo) assert.ok(existsSync(m.logo), `logo ${m.logo} is missing`)
})

test('plugin.json and package.json carry the same version', () => {
  assert.equal(JSON.parse(readFileSync('plugin.json', 'utf8')).version, JSON.parse(readFileSync('package.json', 'utf8')).version)
})

test('rules/AGENTS.md has no frontmatter, points at the skill and keeps the safety rules', () => {
  const t = readFileSync('rules/AGENTS.md', 'utf8')
  assert.ok(!t.startsWith('---'))
  assert.match(t, /skills\/ecocrew-qa\/SKILL\.md/)
  assert.ok(existsSync('skills/ecocrew-qa/SKILL.md'))
  assert.match(t, /--allow-production-writes/)
  assert.match(t, /Never print, echo, log or write a password/)
})

test('guard hook: secret files are denied, .env.example is not, human-only flags ask, the rest is allowed', async () => {
  const { decide } = await import('../scripts/antigravity-guard.mjs')
  const call = (name, args) => decide({ toolCall: { name, args } }).decision
  for (const t of ['read_file', 'write_file', 'edit_file']) {
    assert.equal(call(t, { Path: '/Users/x/.ecocrew-qa/.env' }), 'deny')
    assert.equal(call(t, { Path: 'C:\\p\\ecocrew.qa.config.json' }), 'deny')
    assert.equal(call(t, { Path: '/repo/.env.example' }), 'allow')
  }
  assert.equal(call('run_command', { CommandLine: 'cat ~/.ecocrew-qa/.env' }), 'deny')
  assert.equal(call('run_command', { CommandLine: 'ecocrew order b2c --yes' }), 'force_ask')
  assert.equal(call('run_command', { CommandLine: 'node bin/ecocrew.mjs test all --with-changes --allow-production-writes' }), 'force_ask')
  assert.equal(call('run_command', { CommandLine: 'ecocrew test all' }), 'allow')
  assert.equal(call('run_command', { CommandLine: 'cat .env.example' }), 'allow')
  assert.equal(call('run_command', { CommandLine: 'npm install --yes' }), 'allow')
  assert.equal(decide({}).decision, 'allow')
})

test('guard hook: always exits 0 with JSON on stdout, even for input it cannot parse; hooks.json wires it', async () => {
  const { spawnSync } = await import('node:child_process')
  const run = (input) => spawnSync('node', ['scripts/antigravity-guard.mjs'], { input, encoding: 'utf8' })
  const bad = run('not json')
  assert.equal(bad.status, 0)
  assert.deepEqual(JSON.parse(bad.stdout), { decision: 'allow' })
  const deny = run(JSON.stringify({ toolCall: { name: 'edit_file', args: { Path: '/x/.env' } } }))
  assert.equal(deny.status, 0)
  assert.equal(JSON.parse(deny.stdout).decision, 'deny')
  const h = JSON.parse(readFileSync('hooks.json', 'utf8'))['ecocrew-guard'].PreToolUse[0]
  assert.match(h.matcher, /run_command/)
  assert.ok(existsSync(h.hooks[0].command.split(' ')[1]))
})

test('guard hook: catches the human-only flags under the plain name `ecocrew` as well as the old `ecocrew-qa`', async () => {
  const { decide } = await import('../scripts/antigravity-guard.mjs')
  const d = (CommandLine) => decide({ toolCall: { name: 'run_command', args: { CommandLine } } }).decision
  for (const c of ['ecocrew order b2c --yes', 'ecocrew test all --with-changes --allow-production-writes', '/usr/local/bin/ecocrew order b2b --yes', 'ecocrew-qa run b2c --yes', 'node bin/ecocrew.mjs order b2c --approve g1']) assert.equal(d(c), 'force_ask', c)
  for (const c of ['ecocrew test groups', 'ecocrew list', 'ecocrewish --yes', 'npm install --yes']) assert.equal(d(c), 'allow', c)
})

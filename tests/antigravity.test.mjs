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

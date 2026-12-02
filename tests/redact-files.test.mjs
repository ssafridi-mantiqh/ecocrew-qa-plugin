import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { scrubDirectory } from '../src/redact-files.mjs'
import { runMaestroFlow } from '../src/maestro.mjs'

const tree = () => {
  const d = mkdtempSync(join(tmpdir(), 'scrub-'))
  mkdirSync(join(d, 'a', 'b'), { recursive: true })
  writeFileSync(join(d, 'a', 'maestro.log'), 'login with hunter2secret then 1234abcd')
  writeFileSync(join(d, 'a', 'b', 'commands.json'), '{"text":"hunter2secret"}')
  writeFileSync(join(d, 'a', 'shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]))
  return d
}

test('scrubDirectory replaces every secret value in nested text files and reports how many files changed', () => {
  const d = tree()
  const r = scrubDirectory(d, ['hunter2secret', '1234abcd'])
  assert.equal(r.changed, 2)
  assert.equal(readFileSync(join(d, 'a', 'maestro.log'), 'utf8'), 'login with [redacted] then [redacted]')
  assert.equal(readFileSync(join(d, 'a', 'b', 'commands.json'), 'utf8'), '{"text":"[redacted]"}')
})

test('scrubDirectory leaves images untouched and ignores secrets shorter than four characters', () => {
  const d = tree()
  const before = readFileSync(join(d, 'a', 'shot.png'))
  scrubDirectory(d, ['1', 'ab'])
  assert.deepEqual(readFileSync(join(d, 'a', 'shot.png')), before)
  assert.match(readFileSync(join(d, 'a', 'maestro.log'), 'utf8'), /hunter2secret/)
})

test('scrubDirectory on a folder that does not exist is a no-op', () => {
  assert.deepEqual(scrubDirectory('/no/such/dir-xyz', ['hunter2secret']), { changed: 0 })
})

test('runMaestroFlow scrubs the debug folder of the secrets it was given, right after the flow', async () => {
  const d = mkdtempSync(join(tmpdir(), 'dbg-'))
  const exec = async () => { writeFileSync(join(d, 'maestro.log'), 'typed hunter2secret'); return { stdout: 'Tap on "x"... COMPLETED', code: 0 } }
  await runMaestroFlow({ maestroBin: 'm', device: 'd', flow: 'f.yaml', env: { PASSWORD: 'hunter2secret' }, debugDir: d, exec, secrets: ['hunter2secret'] })
  assert.equal(readFileSync(join(d, 'maestro.log'), 'utf8'), 'typed [redacted]')
})

import { readdirSync as ls, readFileSync as rd } from 'node:fs'
import { fileURLToPath } from 'node:url'

test('every place that runs a Maestro flow passes the run secrets, so no flow leaves credentials in its debug folder', () => {
  const root = fileURLToPath(new URL('../src/', import.meta.url))
  const files = []
  const walk = (d) => { for (const n of ls(d, { withFileTypes: true })) (n.isDirectory() ? walk(join(d, n.name)) : n.name.endsWith('.mjs') && files.push(join(d, n.name))) }
  walk(root)
  const offenders = []
  for (const f of files) {
    if (f.endsWith('/maestro.mjs')) continue
    const text = rd(f, 'utf8')
    for (const m of text.matchAll(/runMaestroFlow\(\{([\s\S]*?)\}\)/g)) if (!/secrets/.test(m[1])) offenders.push(f.replace(root, ''))
  }
  assert.deepEqual(offenders, [])
})

// Stop: run the suite (about 1 s) when code changed this session; if it fails, hand the failures back once.
import { execSync, spawnSync } from 'node:child_process'
const input = JSON.parse(await new Promise((r) => { let d = ''; process.stdin.on('data', (c) => (d += c)); process.stdin.on('end', () => r(d || '{}')) }))
if (input.stop_hook_active) process.exit(0) // shortcut: one retry per stop, so a stubborn failure cannot loop forever
const dirty = execSync('git status --porcelain -- src bin chains flows tests', { encoding: 'utf8' }).trim()
if (!dirty) process.exit(0)
const r = spawnSync('npm', ['test'], { encoding: 'utf8' })
if (r.status !== 0) {
  console.error(`npm test failed:\n${(r.stdout + r.stderr).split('\n').filter((l) => /^\s*✖|^ℹ fail|Error:/.test(l)).slice(0, 25).join('\n')}`)
  process.exit(2)
}

import { execFile } from 'node:child_process'

export const APP_PACKAGES = Object.freeze([
  'com.ecocrew.app.sit',
  'com.ecocrew.pickup.sit',
  'com.ecocrew.warehouse.sit'
])

/** Real command runner: never throws; returns stdout and the exit code (127 when the binary is missing). */
export const realExec = (cmd, args) =>
  new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === 'number' ? err.code : 127) : 0
      resolve({ stdout: String(stdout ?? '') + (code !== 0 ? String(stderr ?? '') : ''), code })
    })
  })

export async function listDevices(exec) {
  const { stdout } = await exec('adb', ['devices'])
  return stdout
    .split('\n')
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter((p) => p.length >= 2 && p[0])
    .map(([serial, state]) => ({ serial, state }))
}

export async function missingApps(exec, serial) {
  const { stdout } = await exec('adb', ['-s', serial, 'shell', 'pm', 'list', 'packages'])
  const installed = new Set(stdout.split('\n').map((l) => l.replace(/^package:/, '').trim()))
  return APP_PACKAGES.filter((p) => !installed.has(p))
}

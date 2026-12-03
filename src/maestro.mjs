import { scrubDirectory } from './redact-files.mjs'
/** Thin wrapper around the Maestro CLI: run a flow, parse what happened, read the screen tree. */

const STEP_LINE = /^\s*(.*?)\.\.\. (COMPLETED|FAILED|SKIPPED)\s*$/

/** Turns Maestro's console output into steps; the failed step is the first one marked FAILED. */
export function parseMaestroOutput(text) {
  const steps = []
  for (const line of text.split('\n')) {
    const m = STEP_LINE.exec(line)
    if (m) steps.push({ text: m[1].trim(), status: m[2] })
  }
  const failed = steps.find((s) => s.status === 'FAILED')
  return { steps, failedStep: failed ? failed.text : null }
}

/**
 * Runs one flow file. Parameters go in as `-e KEY=VALUE` arguments only and are never copied
 * into the returned result.
 */
export async function runMaestroFlow({ maestroBin, device, flow, env = {}, debugDir, exec, secrets = [] }) {
  const started = Date.now()
  const envArgs = Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`])
  const args = ['--device', device, 'test', '--debug-output', debugDir, ...envArgs, flow]
  const { stdout, code } = await exec(maestroBin, args)
  scrubDirectory(debugDir, secrets) // the debug output records every value typed into the phone
  const parsed = parseMaestroOutput(stdout)
  // exit 127 is how a missing program shows up: say so, rather than leaving callers to guess at "an earlier order"
  if (code === 127 && parsed.failedStep === null) parsed.failedStep = 'Maestro could not be started (install Maestro 2.13.0 and set MAESTRO_BIN to its path)'
  return {
    passed: code === 0 && parsed.failedStep === null,
    steps: parsed.steps,
    failedStep: parsed.failedStep,
    debugDir,
    durationMs: Date.now() - started
  }
}

/** Reads the current screen tree as JSON (`maestro hierarchy`), skipping any warning lines before it. */
export async function readHierarchy({ maestroBin, device, exec }) {
  const { stdout, code } = await exec(maestroBin, ['--device', device, 'hierarchy'])
  const start = stdout.indexOf('{')
  if (code !== 0 || start === -1) throw new Error(`maestro hierarchy failed (exit ${code})`)
  return JSON.parse(stdout.slice(start))
}

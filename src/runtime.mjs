/** Wires the real world together: the phone, Maestro, and one browser session per admin persona. */
import { realExec, listDevices } from './adb.mjs'
import { readHierarchy } from './maestro.mjs'
import { openSession } from './admin/session.mjs'
import { personaNames } from './config.mjs'

/** The device to use: the configured serial, or the only ready device; otherwise an explanatory error. */
export function pickSerial(devices, wanted) {
  const ready = devices.filter((d) => d.state === 'device')
  if (wanted) {
    const hit = ready.find((d) => d.serial === wanted)
    if (!hit) throw new Error(`Configured device ${wanted} is not connected and ready`)
    return hit.serial
  }
  if (ready.length === 0) throw new Error('No phone connected over USB')
  if (ready.length > 1) throw new Error('More than one device is connected. Set device.serial in your config')
  return ready[0].serial
}

/** Chrome launch options: a visible window (slowed a little so a person can follow it) unless run.showBrowser is false. */
export function browserLaunchOptions(config) {
  return config.run?.showBrowser === false ? { channel: 'chrome', headless: true } : { channel: 'chrome', headless: false, slowMo: 150 }
}

/** Starts Chrome via Playwright, signs in each persona, and finds the phone. Call close() when finished. */
export async function openRuntime({ config, env = process.env, needPhone = true, exec = realExec, sessionsDir = null, personas = null }) {
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch(browserLaunchOptions(config))
  const sessions = {}
  try {
    for (const persona of personas ?? personaNames(config)) sessions[persona] = await openSession({ persona, config, env, browser, sessionsDir })
  } catch (err) {
    await browser.close()
    throw err
  }
  let device = null
  let maestro = null
  if (needPhone) {
    device = pickSerial(await listDevices(exec), config.device?.serial)
    const maestroBin = env.MAESTRO_BIN || 'maestro'
    maestro = { bin: maestroBin, device, hierarchy: () => readHierarchy({ maestroBin, device, exec }) }
  }
  return { browser, sessions, device, maestro, exec, close: () => browser.close() }
}

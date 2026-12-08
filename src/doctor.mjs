import { listDevices, missingApps } from './adb.mjs'
import { validateConfig, missingTarget } from './config.mjs'

const MAESTRO_VERSION = '2.13.0'
const ok = (id, message) => ({ id, ok: true, message, fix: null })
const bad = (id, message, fix = null) => ({ id, ok: false, message, fix })

/** Environment checks in a fixed order. `exec` runs external commands so tests can fake them; `fetchFn` reaches the admin URL. */
export async function doctor({ exec, config, env = process.env, profile = 'full', fetchFn = globalThis.fetch, hasSession = () => false }) {
  const checks = []

  const major = Number(process.versions.node.split('.')[0])
  checks.push(major >= 24 ? ok('node', `Node ${process.versions.node}`) : bad('node', `Node ${process.versions.node} is too old`, 'Install Node 24 or newer'))

  const target = missingTarget(config)
  checks.push(target ? bad('target', target.split('. ')[0], target.split('. ').slice(1).join('. ')) : ok('target', `${config.env.adminUrl} as ${config.personas.superAdmin.email}`))

  if (profile === 'web') {
    const url = config.env?.adminUrl
    if (!url) {
      checks.push(bad('admin-url', 'Skipped: no admin URL to reach'))
    } else try {
      const res = await fetchFn(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(15000) })
      checks.push(res.ok || res.status < 500 ? ok('admin-url', `${url} answers (HTTP ${res.status})`) : bad('admin-url', `${url} answered HTTP ${res.status}`, 'Check the deployment, or pass another --url'))
    } catch (err) {
      checks.push(bad('admin-url', `${url} is not reachable (${err.message})`, 'Check the address, your network, or pass --url <adminUrl>'))
    }
    const webProblems = validateConfig(config, env, { profile: 'web', hasSession })
    checks.push(webProblems.length === 0 ? ok('secrets', 'Web Admin passwords are set') : bad('secrets', webProblems.join('; '), 'Put the missing values in your .env file'))
    return checks
  }

  const adbV = await exec('adb', ['version'])
  checks.push(adbV.code === 0 ? ok('adb', 'adb found') : bad('adb', 'adb not found', 'Install Android platform-tools and put adb on your PATH'))

  let serial = null
  const devices = adbV.code === 0 ? await listDevices(exec) : []
  const wanted = config.device?.serial
  const candidates = wanted ? devices.filter((d) => d.serial === wanted) : devices
  if (candidates.length === 0) {
    checks.push(bad('device', 'No phone connected over USB', 'Connect the phone with a cable and turn on USB debugging'))
  } else if (candidates.length > 1) {
    checks.push(bad('device', 'More than one device is connected', 'Set device.serial in your config'))
  } else if (candidates[0].state !== 'device') {
    const fix = candidates[0].state === 'unauthorized' ? 'Accept the USB debugging prompt on the phone' : `Reconnect the phone (state: ${candidates[0].state})`
    checks.push(bad('device', `Phone ${candidates[0].serial} is ${candidates[0].state}`, fix))
  } else {
    serial = candidates[0].serial
    checks.push(ok('device', `Phone ${serial} connected`))
  }

  if (serial) {
    const missing = await missingApps(exec, serial)
    checks.push(missing.length === 0 ? ok('apps', 'User, Pickup and Warehouse apps installed') : bad('apps', `Missing apps: ${missing.join(', ')}`, 'Install the SIT builds of the missing apps'))
  } else {
    checks.push(bad('apps', 'Skipped: no usable phone', null))
  }

  const maestroBin = env.MAESTRO_BIN || 'maestro'
  const mv = await exec(maestroBin, ['--version'])
  checks.push(
    mv.code === 0 && mv.stdout.includes(MAESTRO_VERSION)
      ? ok('maestro', `Maestro ${MAESTRO_VERSION}`)
      : bad('maestro', `Maestro ${MAESTRO_VERSION} is required (found: ${mv.code === 0 ? mv.stdout.trim().split('\n').pop() : 'not runnable'})`, 'Install Maestro 2.13.0 and set MAESTRO_BIN to its path')
  )

  const problems = validateConfig(config, env)
  checks.push(problems.length === 0 ? ok('secrets', 'Required environment variables are set') : bad('secrets', problems.join('; '), 'Put the missing values in your .env file'))

  if (serial) {
    const zen = await exec('adb', ['-s', serial, 'shell', 'settings', 'get', 'global', 'zen_mode'])
    checks.push(zen.code === 0 && zen.stdout.trim() !== '0' ? ok('notifications', 'Do Not Disturb is on') : bad('notifications', 'Do Not Disturb is off; banners can cover taps', 'Turn on Do Not Disturb on the phone'))
  } else {
    checks.push(bad('notifications', 'Skipped: no usable phone', null))
  }

  return checks
}

import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createNetRecorder } from '../netrecorder.mjs'
import { passwordVarFor } from '../config.mjs'
import { writePrivateFile } from '../home.mjs'
import { NotApplicable } from '../not-applicable.mjs'

/** Where one persona's saved browser session lives for one admin URL (never shared between URLs). */
export function sessionFilePath(dir, adminUrl, persona) {
  const hash = createHash('sha256').update(String(adminUrl).replace(/\/+$/, '')).digest('hex').slice(0, 12)
  return join(dir, `${hash}-${persona}.json`)
}

/** One logged-in Web Admin browser context per persona (isolated cookies), with city control. */

export const needsLogin = (url) => url.includes('/auth/sign-in')

export const cityDrift = (current, target) => current !== target

const readCity = (page) =>
  page.evaluate(() => document.querySelector('.ant-select-selection-item')?.innerText?.trim() ?? null)

/**
 * Makes the header city selector show `name` and keep showing it, or throws. The app resets the city
 * shortly after a page loads, so after selecting we wait and re-read, and select again if it flipped back.
 * Works on any page-like object.
 */
export async function ensureCityOn(page, name, { attempts = 3, settleMs = 1500 } = {}) {
  let last = null
  for (let selections = 0; ; selections++) {
    last = await readCity(page)
    if (!cityDrift(last, name)) {
      await page.waitForTimeout(settleMs)
      last = await readCity(page)
      if (!cityDrift(last, name)) return
    }
    if (selections >= attempts) break
    await page.locator('.ant-select-selector').first().click()
    await page.waitForTimeout(500)
    // the dropdown option only: getByTitle also matches the selected item and Playwright rejects ambiguity
    await page.locator(`.ant-select-item-option[title="${name}"]`).click()
    await page.waitForTimeout(settleMs)
  }
  throw new Error(`Selected city is "${last}" but "${name}" was expected`)
}

/** The city names offered by the header selector (it is opened, read and closed again). */
export async function readCityOptionsOn(page) {
  await page.locator('.ant-select-selector').first().click()
  await page.waitForTimeout(500)
  const names = await page.locator('.ant-select-item-option').evaluateAll((els) => els.map((e) => e.getAttribute('title') ?? e.textContent ?? ''))
  await page.keyboard.press('Escape')
  return names.map((n) => n.trim()).filter(Boolean)
}

const APP_SHELL = '.ant-select-selection-item, aside'

/**
 * The app redirects to sign-in on the client a moment after the page loads, so the URL alone cannot say
 * whether we are signed in. Wait for whichever shows first: the app shell or the sign-in form.
 */
async function settle(page) {
  const app = page.waitForSelector(APP_SHELL, { timeout: 30000 }).then(() => 'app')
  const signin = page.getByRole('textbox', { name: 'Please enter your email' }).waitFor({ timeout: 30000 }).then(() => 'signin')
  app.catch(() => {})
  signin.catch(() => {})
  return Promise.race([app, signin])
}

const authError = (url) => Object.assign(new Error(`Signed out (landed on ${url})`), { code: 'AUTH' })

/**
 * Opens a persona's session. `browser` is a Playwright Browser; each persona gets its own context.
 * `goto` throws an AUTH error when the app redirects to sign-in, so callers can use withReauth.
 */
export async function openSession({ persona, config, env = process.env, browser, sessionsDir = null }) {
  const base = config.env.adminUrl.replace(/\/$/, '')
  const email = config.personas?.[persona]?.email
  const passwordVar = passwordVarFor(persona)
  const stateFile = sessionsDir ? sessionFilePath(sessionsDir, config.env.adminUrl, persona) : null
  const context = await browser.newContext(stateFile && existsSync(stateFile) ? { storageState: stateFile } : {})
  const page = await context.newPage()
  const net = config.run?.network?.enabled === false ? null : createNetRecorder({ persona, apiBase: config.env.apiBase, adminUrl: config.env.adminUrl })
  net?.attach(context, page)

  let signIns = 0
  async function signInOnce() {
    const password = env[passwordVar]
    if (!email) throw new Error(`personas.${persona}.email is not set in the config`)
    // a saved session that has expired and no password to sign in again: skip with the reason, never a false failure
    if (!password) throw new NotApplicable(`the saved ${persona} login has expired and ${passwordVar} is not set; set it in your .env to sign in again`)
    await page.goto(`${base}/auth/sign-in`)
    await page.getByRole('textbox', { name: 'Please enter your email' }).fill(email)
    await page.getByRole('textbox', { name: 'Please enter your password' }).fill(password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.waitForURL((u) => !needsLogin(u.toString()), { timeout: 30000 })
    // The URL changes before the session is stored; wait for the app shell (header city selector)
    // so a following page load does not land back on sign-in.
    await page.waitForSelector(APP_SHELL, { timeout: 30000 })
    if (stateFile) writePrivateFile(stateFile, JSON.stringify(await context.storageState()))
    signIns++
    process.stderr.write(`  ${persona}: signed in\n`) // a sign-in in the middle of a run shows up here
  }

  // the sandbox is sometimes slow (OBSERVED: sign-in pages timing out at 30 s): try up to three times before giving up
  async function signIn() {
    for (let attempt = 1; ; attempt++) {
      try {
        return await signInOnce()
      } catch (err) {
        if (err.name !== 'TimeoutError' || attempt >= 3) throw err
      }
    }
  }

  const session = {
    persona,
    baseUrl: base,
    page,
    context,
    net,
    async ensureLoggedIn() {
      if (page.url() === 'about:blank') await page.goto(`${base}/dashboard`)
      if (needsLogin(page.url()) || (await settle(page)) === 'signin') await signIn()
    },
    /** Stays on the current page when it already shows the app (sidebar); otherwise opens `path`. Saves a page load. */
    async ensureShell(path = '/dashboard') {
      if (page.url() !== 'about:blank' && !needsLogin(page.url()) && (await page.locator('aside li').count()) > 0) return
      await session.goto(path)
    },
    async goto(path) {
      await page.goto(`${base}${path}`)
      if (needsLogin(page.url()) || (await settle(page)) === 'signin') throw authError(page.url())
    },
    /**
     * A page in a throwaway context holding this login's storage minus its cookies, as if the session had expired. The run's own
     * login is never signed out by it. Close it with the returned close().
     */
    async signedOutPage() {
      const { origins } = await context.storageState()
      const spare = await browser.newContext({ storageState: { cookies: [], origins } })
      return { page: await spare.newPage(), close: () => spare.close() }
    },
    detectedApiBase: () => net?.detectedApiBase?.() ?? null,
    cityOptions: () => readCityOptionsOn(page),
    currentCity: () => readCity(page),
    ensureCity: (name) => ensureCityOn(page, name),
    async waitForResponse(urlPart, action) {
      const response = page.waitForResponse((r) => r.url().includes(urlPart), { timeout: 60000 })
      await action()
      return response
    },
    close: () => context.close()
  }
  await session.ensureLoggedIn()
  if (!signIns) process.stderr.write(`  ${persona}: saved session reused\n`)
  return session
}

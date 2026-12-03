import { test } from 'node:test'
import assert from 'node:assert/strict'
import { needsLogin, cityDrift, ensureCityOn } from '../src/admin/session.mjs'

test("needsLogin true for 'https://x/auth/sign-in', false for '/dashboard'", () => {
  assert.equal(needsLogin('https://x/auth/sign-in'), true)
  assert.equal(needsLogin('https://x/auth/sign-in?redirect=%2Fdashboard'), true)
  assert.equal(needsLogin('https://x/dashboard'), false)
  assert.equal(needsLogin('/dashboard'), false)
})

test("cityDrift('Pune','Kadapa') is true, ('Kadapa','Kadapa') false, (null,'Kadapa') true", () => {
  assert.equal(cityDrift('Pune', 'Kadapa'), true)
  assert.equal(cityDrift('Kadapa', 'Kadapa'), false)
  assert.equal(cityDrift(null, 'Kadapa'), true)
})

/** A page whose header city can be read, and changed by clicking the selector then the option title. */
function fakePage({ city, selectWorks = true }) {
  const state = { city, clicks: [] }
  return {
    state,
    evaluate: async () => state.city,
    locator: (sel) => ({
      first: () => ({ click: async () => { state.clicks.push('selector') } }),
      click: async () => { const t = /title="([^"]+)"/.exec(sel)?.[1]; state.clicks.push(`option:${t}`); if (selectWorks) state.city = t }
    }),
    getByTitle: (title) => ({ click: async () => { if (state.city === title) throw new Error('strict mode violation'); state.clicks.push(`option:${title}`); if (selectWorks) state.city = title } }),
    waitForTimeout: async () => {}
  }
}

test('ensureCityOn leaves the page alone when the city already matches', async () => {
  const page = fakePage({ city: 'Kadapa' })
  await ensureCityOn(page, 'Kadapa')
  assert.deepEqual(page.state.clicks, [])
})

test('ensureCityOn opens the selector and picks the option when the city drifted', async () => {
  const page = fakePage({ city: 'Pune' })
  await ensureCityOn(page, 'Kadapa')
  assert.deepEqual(page.state.clicks, ['selector', 'option:Kadapa'])
  assert.equal(page.state.city, 'Kadapa')
})

test('ensureCityOn throws when the city still differs after the click', async () => {
  const page = fakePage({ city: 'Pune', selectWorks: false })
  await assert.rejects(ensureCityOn(page, 'Kadapa'), /Selected city is "Pune" but "Kadapa" was expected/)
})

/**
 * Fake browser that behaves like the real app: the URL stays as requested after goto (the SPA redirects to
 * sign-in a moment later), the sign-in form appears while signed out, and the app shell only once signed in.
 */
function fakeBrowser({ signedIn = false } = {}) {
  const calls = []
  const st = { signedIn }
  let url = 'about:blank'
  const never = () => new Promise(() => {})
  const page = {
    url: () => url,
    goto: async (u) => { calls.push(`goto:${u.replace(/^https?:\/\/[^/]+/, '')}`); url = u },
    getByRole: (_role, { name }) => ({
      fill: async () => { calls.push(`fill:${name}`) },
      click: async () => { calls.push(`click:${name}`); if (name === 'Sign in') { st.signedIn = true; url = 'https://x/dashboard' } },
      waitFor: async () => (st.signedIn ? never() : undefined)
    }),
    waitForURL: async () => { calls.push('waitForURL') },
    waitForSelector: async (sel) => { calls.push(`waitForSelector:${sel}`); return st.signedIn ? undefined : never() },
    evaluate: async () => 'Kadapa',
    waitForTimeout: async () => {},
    on: () => {}
  }
  return { calls, browser: { newContext: async () => ({ newPage: async () => page, close: async () => {}, on: () => {} }) } }
}

const cfg = async () => {
  const { loadConfig } = await import('../src/config.mjs')
  const config = loadConfig(undefined, {})
  config.env.adminUrl = 'https://x'
  config.personas.superAdmin.email = 'a@b.in'
  return config
}

test('openSession signs in even when the URL still shows /dashboard right after the first load', async () => {
  const { openSession } = await import('../src/admin/session.mjs')
  const { calls, browser } = fakeBrowser()
  await openSession({ persona: 'superAdmin', config: await cfg(), env: { ECOCREW_SUPERADMIN_PASSWORD: 'pw' }, browser })
  assert.ok(calls.includes('click:Sign in'), `never signed in: ${calls}`)
})

test('openSession waits for the app shell after signing in, before returning', async () => {
  const { openSession } = await import('../src/admin/session.mjs')
  const { calls, browser } = fakeBrowser()
  await openSession({ persona: 'superAdmin', config: await cfg(), env: { ECOCREW_SUPERADMIN_PASSWORD: 'pw' }, browser })
  const iClick = calls.indexOf('click:Sign in')
  const iShell = calls.lastIndexOf('waitForSelector:.ant-select-selection-item, aside')
  assert.ok(iClick >= 0 && iShell > iClick, `app shell was not awaited after sign-in: ${calls}`)
})

test('session.goto throws an AUTH error when the sign-in form appears although the URL did not change', async () => {
  const { openSession } = await import('../src/admin/session.mjs')
  const { browser } = fakeBrowser({ signedIn: true })
  const session = await openSession({ persona: 'superAdmin', config: await cfg(), env: { ECOCREW_SUPERADMIN_PASSWORD: 'pw' }, browser })
  // the session is lost behind our back
  const page = session.page
  page.getByRole = (_r, { name }) => ({ fill: async () => {}, click: async () => {}, waitFor: async () => undefined })
  page.waitForSelector = () => new Promise(() => {})
  await assert.rejects(session.goto('/pickup-schedule/list-pickup-schedule/Completed'), (e) => e.code === 'AUTH')
})

test('openSession never writes the password into the recorded calls', async () => {
  const { openSession } = await import('../src/admin/session.mjs')
  const { calls, browser } = fakeBrowser()
  await openSession({ persona: 'superAdmin', config: await cfg(), env: { ECOCREW_SUPERADMIN_PASSWORD: 'pw-secret' }, browser })
  assert.ok(!calls.join('|').includes('pw-secret'))
})

test('ensureCityOn selects again when the app flips the city back after the first selection', async () => {
  const state = { city: 'Pune', clicks: [], readsSinceSet: 0, flipsLeft: 1 }
  const page = {
    evaluate: async () => {
      if (state.city === 'Kadapa') {
        state.readsSinceSet++
        if (state.readsSinceSet === 2 && state.flipsLeft > 0) { state.flipsLeft--; state.city = 'Pune' }
      }
      return state.city
    },
    locator: (sel) => ({
      first: () => ({ click: async () => { state.clicks.push('selector') } }),
      click: async () => { const t = /title="([^"]+)"/.exec(sel)?.[1]; state.clicks.push(`option:${t}`); state.city = t; state.readsSinceSet = 0 }
    }),
    getByTitle: (t) => ({ click: async () => { if (state.city === t) throw new Error('strict mode violation'); state.clicks.push(`option:${t}`); state.city = t; state.readsSinceSet = 0 } }),
    waitForTimeout: async () => {}
  }
  await ensureCityOn(page, 'Kadapa')
  assert.equal(state.city, 'Kadapa')
  assert.equal(state.clicks.filter((c) => c === 'option:Kadapa').length, 2, JSON.stringify(state.clicks))
})

test('ensureCityOn targets the dropdown option, never a locator that also matches the selected item', async () => {
  // the app applies the new city between our read and our click, so the title now matches two elements
  const state = { city: 'Pune', clicks: [], reads: 0 }
  const page = {
    evaluate: async () => { const c = state.city; if (++state.reads === 1) state.city = 'Kadapa'; return c },
    locator: (sel) => ({
      first: () => ({ click: async () => { state.clicks.push('selector') } }),
      click: async () => { state.clicks.push(`option:${/title="([^"]+)"/.exec(sel)?.[1]}`) }
    }),
    getByTitle: () => ({ click: async () => { throw new Error('strict mode violation: getByTitle resolved to 2 elements') } }),
    waitForTimeout: async () => {}
  }
  await ensureCityOn(page, 'Kadapa')
  assert.equal(state.city, 'Kadapa')
})

test('openSession attaches a network recorder unless run.network.enabled is false', async () => {
  const { openSession } = await import('../src/admin/session.mjs')
  const on = await openSession({ persona: 'superAdmin', config: await cfg(), env: { ECOCREW_SUPERADMIN_PASSWORD: 'pw' }, browser: fakeBrowser({ signedIn: true }).browser })
  assert.equal(typeof on.net.setStep, 'function')
  const config = await cfg()
  config.run.network.enabled = false
  const off = await openSession({ persona: 'superAdmin', config, env: { ECOCREW_SUPERADMIN_PASSWORD: 'pw' }, browser: fakeBrowser({ signedIn: true }).browser })
  assert.equal(off.net, null)
})

test('the signed-in marker also matches the sidebar, so pages without a city selector (Admin users) load', async () => {
  const { openSession } = await import('../src/admin/session.mjs')
  const { calls, browser } = fakeBrowser({ signedIn: true })
  const s = await openSession({ persona: 'superAdmin', config: await cfg(), env: { ECOCREW_SUPERADMIN_PASSWORD: 'pw' }, browser })
  await s.goto('/admin-users')
  const waits = calls.filter((c) => c.startsWith('waitForSelector:'))
  assert.ok(waits.length > 0 && waits.every((w) => w.includes('aside')), JSON.stringify(waits))
})

test('sign-in is retried when the sandbox is slow: a first TimeoutError does not end the run, a third one does', async () => {
  const { openSession } = await import('../src/admin/session.mjs')
  const timeout = () => Object.assign(new Error('Timeout 30000ms exceeded'), { name: 'TimeoutError' })
  const make = (failures) => {
    let attempts = 0
    const { browser } = fakeBrowser()
    const ctxFn = browser.newContext
    browser.newContext = async () => {
      const c = await ctxFn()
      const origNewPage = c.newPage
      c.newPage = async () => {
        const page = await origNewPage()
        const origWait = page.waitForSelector
        const origClick = page.getByRole
        page.getByRole = (role, o) => {
          const l = origClick(role, o)
          if (o.name === 'Sign in') { const click = l.click; l.click = async () => { attempts++; await click(); } }
          return l
        }
        page.waitForSelector = async (sel, opts) => {
          if (/aside/.test(sel) && attempts >= 1 && attempts <= failures) throw timeout()
          return origWait(sel, opts)
        }
        return page
      }
      return c
    }
    return { browser, attempts: () => attempts }
  }
  const ok = make(1)
  await openSession({ persona: 'superAdmin', config: await cfg(), env: { ECOCREW_SUPERADMIN_PASSWORD: 'pw' }, browser: ok.browser })
  assert.equal(ok.attempts(), 2)
  const dead = make(5)
  await assert.rejects(openSession({ persona: 'superAdmin', config: await cfg(), env: { ECOCREW_SUPERADMIN_PASSWORD: 'pw' }, browser: dead.browser }), /Timeout/)
  assert.equal(dead.attempts(), 3)
})

test('an expired saved session with no password is a skip (NotApplicable), not a failure', async () => {
  const { openSession } = await import('../src/admin/session.mjs')
  const { browser } = fakeBrowser()
  await assert.rejects(
    openSession({ persona: 'superAdmin', config: await cfg(), env: {}, browser }),
    (err) => err.code === 'NOT_APPLICABLE' && /expired/.test(err.message)
  )
})

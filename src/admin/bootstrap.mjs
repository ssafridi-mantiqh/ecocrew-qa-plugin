/**
 * Creates the QA logins a new environment is missing, from the Super Admin: a pickup executive, a warehouse manager and a
 * franchise admin. Everything is named QA-... and the passwords go to the tester's .env, never to a report or the screen.
 * Executives and managers cannot be deleted in the admin (only blocked), so what this creates stays as test data.
 */
import { makeExecutiveData, fillExecutiveForm, writeTinyPng } from './executive.mjs'

const KINDS = { executive: 'executive', manager: 'manager', subadmin: 'subAdmin', subAdmin: 'subAdmin' }

/** --only executive,manager,subadmin as kinds; throws on an unknown name. */
export function parseOnly(value) {
  if (!value) return null
  return value.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    if (!KINDS[x]) throw new Error(`--only takes executive, manager or subadmin (got "${x}")`)
    return KINDS[x]
  })
}

/**
 * Each login's state from config (which already holds the .env identifiers) and env: ready = id and password, partial = one of them
 * (bootstrap leaves it alone: making a new account would pair a fresh password with someone else's id), missing = neither.
 */
export function loginStatus(config, env = process.env) {
  const state = (id, pw) => (id && pw ? 'ready' : id || pw ? 'partial' : 'missing')
  return {
    executive: state(config.executive?.mobile, env.ECOCREW_EXECUTIVE_PASSWORD),
    manager: state(config.manager?.mobile, env.ECOCREW_MANAGER_PASSWORD),
    subAdmin: state(config.personas?.subAdmin?.email, env.ECOCREW_SUBADMIN_PASSWORD)
  }
}

/** What to create, in order: the logins that are missing, limited to `only` when given. have = { executive, manager, subAdmin } booleans. */
export function planBootstrap(have, only = null) {
  return ['executive', 'manager', 'subAdmin'].filter((k) => !have[k] && (!only || only.includes(k))).map((kind) => ({ kind }))
}

/** .env text with these keys added. A key that already has a value is never overwritten; an empty `KEY=` line is filled in place. */
export function upsertEnv(text, entries) {
  const lines = text.split('\n')
  const todo = { ...entries }
  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(lines[i])
    if (!m || !(m[1] in todo)) continue
    if (m[2].trim() === '') lines[i] = `${m[1]}=${todo[m[1]]}`
    delete todo[m[1]]
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  return `${[...lines, ...Object.entries(todo).map(([k, v]) => `${k}=${v}`)].join('\n')}\n`
}

/** Throwaway identity shared by the three accounts of one bootstrap: QA names, a 90000xxxxx mobile and a random password. */
export function makeBootstrapData(runId, { city }, rng = Math.random) {
  const base = makeExecutiveData(runId, { city }, rng)
  const tag = String(runId).split('-').pop()
  return { ...base, managerName: 'QA Franchise Manager', adminName: 'QA Franchise Admin', adminEmail: `qa-franchise-${tag}@example.com` }
}

/** Presses a save button and waits for the POST the form sends: some forms stay open after saving, so the page is not the signal. */
async function saveAndWait(s, button, urlPart, wait) {
  const done = s.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes(urlPart), { timeout: wait })
  await s.page.getByRole('button', { name: button }).click()
  const r = await done
  if (r.status() >= 400) throw new Error(`Saving was refused (HTTP ${r.status()}), so nothing was created`)
}

/** The add-manager form. OBSERVED 2026-12-03: it saves (HTTP 201) and stays on the form with no message. */
export async function fillManagerForm(s, data, { warehouse, png, wait = 20000 }) {
  const p = s.page
  await s.goto('/warehouse-and-manager/manager-add-edit')
  await p.waitForTimeout(3000)
  const f = (id, v) => p.locator(`#addEditWarehouseManagerForm_${id}`).fill(v)
  await f('name', data.managerName); await f('mobile', data.mobile); await f('email', `qa-manager-${data.mobile}@example.com`)
  await f('password', data.password); await f('address', data.address); await f('state', data.state); await f('city', data.homeCity); await f('pincode', data.pincode)
  await p.locator('input[type=file]').nth(0).setInputFiles(png)
  await p.waitForTimeout(1500)
  await p.locator('.ant-select', { has: p.locator('#addEditWarehouseManagerForm_warehouseId') }).first().click()
  await p.locator(`.ant-select-item-option[title*="${warehouse}"]`).first().click()
  await p.locator('.ant-select', { has: p.locator('#addEditWarehouseManagerForm_idProofName') }).first().click()
  await p.locator(`.ant-select-item-option[title="${data.idProof}"]`).first().click()
  await p.locator('input[type=file]').nth(1).setInputFiles(png)
  await p.waitForTimeout(2000)
  await saveAndWait(s, 'SAVE', '/warehouse-manager', wait)
}

/** The Admin users > Admins > Add dialog. Role and City are multi-pickers that need Done; SAVE is ignored without an ID proof file. */
export async function fillAdminForm(s, data, { role, city, png, wait = 20000 }) {
  const p = s.page
  await s.goto('/admin-users')
  await p.waitForTimeout(3000)
  await p.getByText('Admins', { exact: true }).first().click()
  await p.waitForTimeout(2000)
  await p.getByRole('button', { name: 'Add' }).first().click()
  await p.waitForTimeout(2500)
  await p.locator('#adminName').fill(data.adminName); await p.locator('#adminEmail').fill(data.adminEmail)
  await p.locator('#adminPassword').fill(data.password); await p.locator('#adminPassConfirm').fill(data.password)
  await p.getByRole('button', { name: 'Select admin role' }).click({ force: true })
  await p.getByText(role, { exact: true }).last().click()
  await p.getByRole('button', { name: 'Done' }).click()
  await p.getByRole('button', { name: new RegExp(`Select city|^${city}`) }).first().click({ force: true })
  await p.getByText(city, { exact: true }).last().click()
  await p.getByRole('button', { name: 'Done' }).click()
  await p.locator('input[type=file]').last().setInputFiles(png)
  await p.waitForTimeout(2500)
  await saveAndWait(s, 'Save', '/admin-auth', wait)
}

/**
 * Creates what plan lists. Returns { env, created } where env holds the new secrets for the .env file (never print them).
 * `deps` lets a test replace the form fillers.
 */
export async function runBootstrap(s, plan, { city, warehouse, adminRole, runId, deps = {} } = {}) {
  const png = (deps.png ?? writeTinyPng)()
  const env = {}
  const created = []
  for (const { kind } of plan) {
    // each account gets its own mobile (the same number on an executive and a manager could clash)
    const data = makeBootstrapData(runId, { city })
    data.state = 'Karnataka'
    data.pincode = '560066'
    if (kind === 'executive') {
      await (deps.fillExecutive ?? fillExecutiveForm)(s, data, { save: true, idFile: png })
      Object.assign(env, { ECOCREW_EXECUTIVE_MOBILE: data.mobile, ECOCREW_EXECUTIVE_PASSWORD: data.password })
    } else if (kind === 'manager') {
      await (deps.fillManager ?? fillManagerForm)(s, data, { warehouse, png })
      Object.assign(env, { ECOCREW_MANAGER_MOBILE: data.mobile, ECOCREW_MANAGER_PASSWORD: data.password })
    } else {
      await (deps.fillAdmin ?? fillAdminForm)(s, data, { role: adminRole, city, png })
      Object.assign(env, { ECOCREW_SUBADMIN_EMAIL: data.adminEmail, ECOCREW_SUBADMIN_ROLE: adminRole, ECOCREW_SUBADMIN_PASSWORD: data.password })
    }
    created.push(kind)
  }
  return { env, created }
}

/** Master directory > Pickup executives: the add form. */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A 1x1 PNG in a temp folder: the add form silently refuses to save without an ID proof file. */
export function writeTinyPng() {
  const path = join(mkdtempSync(join(tmpdir(), 'qa-id-')), 'id-proof.png')
  writeFileSync(path, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))
  return path
}

/** The validation messages the live form shows when SAVE is pressed with nothing filled in (seen 2026-12-02). */
export const REQUIRED_MESSAGES = [
  'Please enter name', 'Please enter phone no.', 'Please enter email', 'Please enter address', 'Please enter state',
  'Please enter Pincode', 'Please enter home city', 'Please enter valid upi id', 'Please select identity proof', 'Please enter password'
]

function FORM_ERRORS() {
  return [...document.querySelectorAll('.ant-form-item-explain-error, .ant-form-item-has-error .ant-form-item-explain')].map((e) => e.innerText.trim()).filter(Boolean)
}

/**
 * Opens the add-executive form and presses SAVE with every field empty: the form must refuse and say what is missing.
 * Creates nothing; if the page leaves the form something unexpected was saved, so it throws.
 */
export async function submitEmptyExecutiveForm(s) {
  await s.goto('/pickup-executives/add-pickExec')
  await s.page.waitForTimeout(3000)
  await s.page.getByRole('button', { name: 'SAVE' }).click()
  await s.page.waitForTimeout(1500)
  if (!s.page.url().includes('/add-pickExec')) throw new Error('Pressing SAVE on an empty form left the add form: a record may have been created, check the executive list')
  return [...new Set(await s.page.evaluate(FORM_ERRORS))]
}

/** A recognisable throwaway executive: QA- name and email, a 90000xxxxx mobile, a UPI-shaped id and a random password. */
export function makeExecutiveData(runId, { city }, rng = Math.random) {
  const tag = String(runId).split('-').pop()
  const digits = (n) => Array.from({ length: n }, () => Math.floor(rng() * 10)).join('')
  const pick = (chars, n) => Array.from({ length: n }, () => chars[Math.floor(rng() * chars.length)]).join('')
  return {
    name: `QA-${tag}-Executive`,
    mobile: `90000${digits(5)}`,
    email: `qa-${tag}@example.com`,
    address: 'QA test address, do not visit',
    state: 'Andhra Pradesh',
    pincode: '516001',
    homeCity: city,
    workingCity: city,
    upi: `qa${tag}@upi`,
    idProof: 'Adhaar card',
    // upper, lower and digit guaranteed, then random: never printed, only kept in memory for the login check
    password: `Qa${pick('ABCDEFGHJKLMNPQRSTUVWXYZ', 3)}${pick('abcdefghijkmnpqrstuvwxyz', 4)}${digits(5)}`
  }
}

/**
 * Fills the add-executive form; presses SAVE only when options.save is true. OBSERVED 2026-12-02: without an ID proof file SAVE
 * does nothing at all (no message, no request), so a file is required to save and a save that leaves the form open is an error.
 */
export async function fillExecutiveForm(s, data, { save = false, idFile = null, saveWaitMs = 15000 } = {}) {
  if (save && !idFile) throw new Error('An ID proof file is needed to save (the form silently ignores SAVE without one)')
  await s.goto('/pickup-executives/add-pickExec')
  await s.page.waitForTimeout(3000)
  const fields = { name: data.name, phone: data.mobile, email: data.email, address: data.address, state: data.state, pincode: data.pincode, city: data.homeCity, upiNumber: data.upi, pass: data.password }
  for (const [id, value] of Object.entries(fields)) await s.page.locator(`#pickup-executive_${id}`).fill(value)
  // Working City is a disabled field that mirrors the city chosen in the header: check it, never create in the wrong city
  const shown = (await s.page.locator('.ant-select', { has: s.page.locator('#pickup-executive_cityId') }).first().innerText()).trim()
  if (shown !== data.workingCity) throw new Error(`Working City shows "${shown}" but "${data.workingCity}" was expected (select the city in the header first)`)
  await s.page.locator('.ant-select', { has: s.page.locator('#pickup-executive_idProofName') }).first().click()
  await s.page.locator(`.ant-select-item-option[title="${data.idProof}"]`).first().click()
  if (idFile) {
    await s.page.locator('input[type=file]').nth(0).setInputFiles(idFile)
    await s.page.waitForTimeout(2000) // the upload must register before SAVE, or SAVE is ignored
  }
  if (save) {
    await s.page.getByRole('button', { name: 'SAVE' }).click()
    const deadline = Date.now() + saveWaitMs
    while (s.page.url().includes('/add-pickExec') && Date.now() < deadline) await s.page.waitForTimeout(500)
    if (s.page.url().includes('/add-pickExec')) throw new Error('SAVE did not save: the form is still open after the wait, so the executive was not created')
  }
}

function EXECUTIVE_ROWS() {
  return [...document.querySelectorAll('main tbody tr.ant-table-row')].map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim()))
}
function CLICK_NEXT() {
  const next = document.querySelector('.ant-pagination-next:not(.ant-pagination-disabled)')
  if (!next) return false
  next.click()
  return true
}
function CLICK_ROW_BUTTON({ mobile, button }) {
  const row = [...document.querySelectorAll('main tbody tr.ant-table-row')].find((r) => r.querySelectorAll('td')[2]?.innerText.trim() === mobile)
  const target = row && [...row.querySelectorAll('td:last-child button, td:last-child a')].find((b) => b.innerText.trim() === button)
  if (!target) return false
  target.click()
  return true
}

const LIST = '/master-directory/pickup-executives/list-pickup-executives'

async function openList(s) {
  await s.goto(LIST)
  await s.page.waitForSelector('main tbody tr.ant-table-row', { timeout: 30000 })
  await s.page.waitForTimeout(1500)
}

/** The list row for this mobile as {name, mobile, email, status, actions} (actions = the buttons in the last cell), looking through every page, or null. */
export async function findExecutive(s, mobile) {
  await openList(s)
  for (let pages = 0; pages < 30; pages++) {
    const hit = (await s.page.evaluate(EXECUTIVE_ROWS)).find((c) => c[2] === mobile)
    if (hit) return { name: hit[1], mobile: hit[2], email: hit[3], status: hit[4], actions: hit.at(-1) }
    if (!(await s.page.evaluate(CLICK_NEXT))) return null
    await s.page.waitForTimeout(1500)
  }
  return null
}

/** What differs between what the form was given and what the list row shows. Empty when the row matches. */
export function judgeExecutiveRow(entered, row) {
  if (!row) return ['The new executive is not in the list']
  const problems = []
  if (row.name !== entered.name) problems.push(`Executive name: entered "${entered.name}", the list shows "${row.name}"`)
  if (row.mobile !== entered.mobile) problems.push(`Mobile: entered ${entered.mobile}, the list shows ${row.mobile}`)
  if (String(row.email).toLowerCase() !== String(entered.email).toLowerCase()) problems.push(`Email: entered ${entered.email}, the list shows ${row.email}`)
  if (!String(row.status ?? '').trim()) problems.push('The list shows no status for the new executive')
  return problems
}

/** Presses Block on the row with this mobile and confirms the dialog if one appears. Executives cannot be deleted. */
export async function blockExecutive(s, mobile) {
  await openList(s)
  for (let pages = 0; pages < 30; pages++) {
    if (await s.page.evaluate(CLICK_ROW_BUTTON, { mobile, button: 'Block' })) {
      await s.page.waitForTimeout(1000)
      // Block opens an "Are you sure want to change the status? No / Yes" popover
      await s.page.locator('.ant-popconfirm').getByRole('button', { name: 'Yes' }).click()
      await s.page.waitForTimeout(2000)
      return
    }
    if (!(await s.page.evaluate(CLICK_NEXT))) break
    await s.page.waitForTimeout(1500)
  }
  throw new Error(`No executive with mobile ${mobile} was found in the list`)
}

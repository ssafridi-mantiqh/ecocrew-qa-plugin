import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDonationNgos, readDonationNgos } from '../src/chains/donation.mjs'

// What the User App's "Select Donations" picker shows (read from a phone on 2026-12-03)
const PICKER = [
  'Unite for better tomorrow', 'Explore their missions, learn about \n their initiatives, and select one to \n support their causes', 'Select Donations',
  'Choose where your contribution goes', 'Select', 'Select', 'GrassRoots Research Foundation', 'Project Smile Trust ',
  'Project Smile is the realization of a vision to serve humanity. We realize that our responsibilities are immense and we have to step up to fulfill the needs of our fellow citizens. We cannot afford to wait for others.',
  'Grassroots Research Foundation, a Sec 8 Company registered under the Ministry of Corporate Affairs, Government Of India, with a powerful mission to make a positive impact on our planet.',
  'View more', 'View more'
]

test('parseDonationNgos keeps the NGO names and drops the labels, descriptions and buttons', () => {
  assert.deepEqual(parseDonationNgos(PICKER), ['GrassRoots Research Foundation', 'Project Smile Trust'])
})

test('parseDonationNgos lists each name once, and nothing when the picker is not open', () => {
  assert.deepEqual(parseDonationNgos([...PICKER, 'Project Smile Trust']), ['GrassRoots Research Foundation', 'Project Smile Trust'])
  assert.deepEqual(parseDonationNgos(['Select payment acceptance mode', 'UPI', 'Donations', 'Choose Donation']), [])
})

test('readDonationNgos opens the picker, scrolls until no new name appears, then goes back', async () => {
  const screens = [
    ['Select payment acceptance mode', 'Choose Donation'],
    ['Select Donations', 'Alpha Trust', 'Beta Society'],
    ['Select Donations', 'Beta Society', 'Gamma Foundation'],
    ['Select Donations', 'Gamma Foundation'],
    ['Select Donations', 'Gamma Foundation']
  ]
  let i = 0
  const calls = []
  const xml = (texts) => `<hierarchy>${texts.map((t, k) => `<node text="${t}" resource-id="" class="x" clickable="true" content-desc="" bounds="[0,${k * 100}][100,${k * 100 + 50}]"/>`).join('')}</hierarchy>`
  const exec = async (cmd, args) => {
    calls.push(args.join(' '))
    if (args.includes('uiautomator')) return { stdout: xml(screens[Math.min(i++, screens.length - 1)]), code: 0 }
    return { stdout: '', code: 0 }
  }
  const names = await readDonationNgos({ exec, serial: 'S', pause: async () => {} })
  assert.deepEqual(names, ['Alpha Trust', 'Beta Society', 'Gamma Foundation'])
  assert.ok(calls.some((c) => c.includes('input tap')), 'it taps Choose Donation')
  assert.ok(calls.some((c) => c.includes('input swipe')), 'it scrolls the carousel')
  assert.ok(calls.at(-1).includes('KEYCODE_BACK'), 'it leaves the picker without choosing anything')
})

/**
 * The User App's donation picker ("Select Donations"): a sideways list of the NGOs a customer can choose from. Maestro cannot read this sheet,
 * so it is read with the adb screen dump. Nothing is chosen and nothing is confirmed: the picker is opened, read, and closed with Back.
 */
import { dumpScreen, findNode, tapNode } from '../adb_ui.mjs'

const LABELS = new Set(['Unite for better tomorrow', 'Select Donations', 'Choose where your contribution goes', 'Select', 'View more', 'Choose Donation'])
const LONGEST_NAME = 70

/** NGO names among the texts on the picker screen (each once, in order); [] when the picker is not open. */
export function parseDonationNgos(texts) {
  const all = texts.map((t) => String(t).replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (!all.includes('Select Donations')) return []
  const names = []
  for (const t of all) {
    if (LABELS.has(t) || t.length > LONGEST_NAME || /^Explore their missions/i.test(t) || names.includes(t)) continue
    names.push(t)
  }
  return names
}

const realPause = (ms) => new Promise((r) => setTimeout(r, ms))

/** Opens the picker from the payout screen, scrolls until no new NGO shows twice in a row, closes it, and returns the names. */
export async function readDonationNgos({ exec, serial, maxSwipes = 8, pause = realPause }) {
  const adb = (...args) => exec('adb', ['-s', serial, ...args])
  const open = findNode(await dumpScreen({ exec, serial }), { text: 'Choose Donation' })
  if (!open) throw new Error('The payout screen has no "Choose Donation" button to open')
  await tapNode({ exec, serial, node: open })
  await pause(2000)
  const seen = []
  let quiet = 0
  for (let i = 0; i <= maxSwipes && quiet < 2; i++) {
    const found = parseDonationNgos((await dumpScreen({ exec, serial })).map((n) => n.text))
    const fresh = found.filter((n) => !seen.includes(n))
    seen.push(...fresh)
    quiet = fresh.length ? 0 : quiet + 1
    await adb('shell', 'input', 'swipe', '900', '1700', '200', '1700', '300')
    await pause(900)
  }
  await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
  return seen
}

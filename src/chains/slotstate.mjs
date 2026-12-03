/** The User App's schedule screen ("When should our pickup executive arrive?"), read from the Maestro hierarchy. */

const STATE_KEYS = ['text', 'enabled', 'clickable', 'selected', 'checked', 'focused']

const walk = (n, out = []) => {
  out.push(n)
  for (const c of n?.children ?? []) walk(c, out)
  return out
}

/**
 * The state of the slot button whose text contains `label` (for example "Evening Slot"): its text and enabled/clickable/selected/
 * checked/focused flags, without any position data (scrolling must not look like a change).
 */
export function parseSlotState(root, label) {
  const nodes = walk(root)
  if (!nodes.some((n) => n?.attributes?.text === 'When should our pickup executive arrive?')) throw new Error('The User App is not on the schedule screen ("When should our pickup executive arrive?")')
  const hit = nodes.find((n) => String(n?.attributes?.text ?? '').includes(label))
  if (!hit) throw new Error(`No slot containing "${label}" is on the schedule screen`)
  return Object.fromEntries(STATE_KEYS.filter((k) => hit.attributes[k] !== undefined).map((k) => [k, hit.attributes[k]]))
}

const NOTICE = /full|unavailable|not available|no slot|limit|sold out|booked|try another|exceed/i

/**
 * After a slot was tapped: whether "Select Payout Option" can be pressed, and any text that sounds like a notice about the slot.
 * (A tapped slot normally enables the button; a full slot may keep it disabled or say so.)
 */
export function parseSlotPick(root) {
  const nodes = walk(root)
  if (!nodes.some((n) => n?.attributes?.text === 'When should our pickup executive arrive?')) throw new Error('The User App is not on the schedule screen ("When should our pickup executive arrive?")')
  const button = nodes.find((n) => n?.attributes?.text === 'Select Payout Option')
  const notices = nodes.map((n) => String(n?.attributes?.text ?? '')).filter((t) => t && NOTICE.test(t) && !/Instructions|preferred|Schedule your pickup/i.test(t))
  return { payoutEnabled: button?.attributes?.enabled ?? 'unknown', notices: [...new Set(notices)] }
}

const ERROR_TEXT = /not available|unavailable|full|limit|sorry|unable|failed|error|cannot|can't|try again|exceed|no slot/i

/** After Confirm Pickup was pressed: {placed, notices}. placed is true only when PICKUP REQUEST PLACED is showing. */
export function parseConfirmOutcome(root) {
  const nodes = walk(root)
  const texts = nodes.map((n) => String(n?.attributes?.text ?? '')).filter(Boolean)
  const placed = texts.includes('PICKUP REQUEST PLACED')
  return { placed, notices: placed ? [] : [...new Set(texts.filter((t) => ERROR_TEXT.test(t) && !/Instructions|preferred|Select payment|Pickup Charges|applicable/i.test(t)))] }
}

const LATE_STEP = /Pickup Charges applicable|Confirm Pickup|PICKUP REQUEST PLACED/

/**
 * What the confirm attempt means: [] when the app refused it, one problem line when it placed an order, and a thrown "inconclusive" error
 * when the flow stopped before the confirm step (login failed, an earlier order is open, ...), which proves nothing about the limit.
 */
export function judgeConfirm({ flowPassed, failedStep, outcome, label }) {
  if (outcome.placed) return [`The app accepted a pickup for ${label} although its group limit is 0: an order now exists and must be cancelled`]
  if (flowPassed) return []
  if (LATE_STEP.test(failedStep ?? '') && outcome.notices.length) return []
  throw new Error(`The User App did not reach the confirm step (stopped at: ${failedStep ?? 'unknown step'}), so the result is inconclusive: nothing can be said about the limit`)
}

/** True when the flow's own wait for the (brief) PICKUP REQUEST PLACED screen completed: more reliable than reading the screen afterwards. */
export function flowSawPlaced(steps) {
  return (steps ?? []).some((s) => /PICKUP REQUEST PLACED/.test(s.text) && s.status === 'COMPLETED')
}

/** The home screen after an address was picked: {serviceable, banner}. The app shows "AREA NOT SERVICEABLE" and a "Sorry! ... is not yet serviceable" line when no group serves the spot. */
export function parseServiceableBanner(root) {
  const texts = walk(root).map((n) => String(n?.attributes?.text ?? '')).filter(Boolean)
  const flag = texts.find((t) => /area not serviceable/i.test(t))
  const sorry = texts.find((t) => /not yet serviceable/i.test(t))
  return { serviceable: !flag && !sorry, banner: sorry ?? flag ?? null }
}

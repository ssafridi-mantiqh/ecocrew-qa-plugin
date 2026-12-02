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

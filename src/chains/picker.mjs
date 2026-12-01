/** The Pickup App's "Complete Pickup" item list, read from the Maestro hierarchy while scrolling. */

export const UI_LABELS = ['Complete Pickup', 'Search for Item', 'Frequently Picked Items', 'Continue']

const texts = (root) => {
  const out = []
  const walk = (n) => {
    const t = n?.attributes?.text
    if (typeof t === 'string' && t.trim()) out.push(t.trim())
    for (const c of n?.children ?? []) walk(c)
  }
  walk(root)
  return out
}

/** Texts on screen minus the screen's own labels. Section headers (categories) stay; the chain accounts for them. */
export const parsePickerHierarchy = (root) => texts(root).filter((t) => !UI_LABELS.includes(t))

/** Scrolls the list until two screens in a row add no new name. `hierarchy()` returns the tree, `swipe()` scrolls up. */
export async function readItemPicker({ hierarchy, swipe, maxScrolls = 25 }) {
  const first = await hierarchy()
  if (!texts(first).includes('Complete Pickup')) throw new Error('The Pickup App is not on the "Complete Pickup" screen (open an order in progress and tap Continue to collection first)')
  const seen = new Set(parsePickerHierarchy(first))
  let quiet = 0
  for (let i = 0; i < maxScrolls && quiet < 2; i++) {
    await swipe()
    const before = seen.size
    for (const n of parsePickerHierarchy(await hierarchy())) seen.add(n)
    quiet = seen.size === before ? quiet + 1 : 0
  }
  return [...seen]
}

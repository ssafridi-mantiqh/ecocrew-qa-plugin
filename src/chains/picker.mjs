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
export const parsePickerHierarchy = (root) => texts(root).filter((t) => !UI_LABELS.includes(t) && !/^\d{1,2}:\d{2}$/.test(t))

/** Scrolls the list until two screens in a row add no new name. `hierarchy()` returns the tree, `swipe()` scrolls up. */
export async function readItemPicker({ hierarchy, swipe, swipeBack = async () => {}, maxScrolls = 25 }) {
  let first = await hierarchy()
  if (!texts(first).includes('Complete Pickup')) throw new Error('The Pickup App is not on the "Complete Pickup" screen (open an order in progress and tap Continue to collection first)')
  // the list may have been left scrolled down: go back to the top, where the "Frequently Picked Items" header is
  for (let i = 0; i < maxScrolls && !texts(first).includes('Frequently Picked Items'); i++) {
    await swipeBack()
    first = await hierarchy()
  }
  const seen = new Set(parsePickerHierarchy(first))
  let quiet = 0
  for (let i = 0; i < maxScrolls && quiet < 2; i++) {
    await swipe()
    const before = seen.size
    for (const n of parsePickerHierarchy(await hierarchy())) seen.add(n)
    quiet = seen.size === before ? quiet + 1 : 0
  }
  // leave the phone as we found it: the next flow expects the list at the top
  let end = await hierarchy()
  for (let i = 0; i < maxScrolls * 2 && !texts(end).includes('Frequently Picked Items'); i++) {
    await swipeBack()
    end = await hierarchy()
  }
  return [...seen]
}

/** The User App's "Select payment acceptance mode" screen, read from the Maestro hierarchy. */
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

/** {options: ['UPI', 'Donation'], ngo: 'Project Smile Trust' | null}. */
export function parsePayoutOptions(root) {
  const all = texts(root)
  if (!all.includes('Select payment acceptance mode')) throw new Error('The User App is not on the "Select payment acceptance mode" screen')
  const options = []
  if (all.includes('UPI')) options.push('UPI')
  if (all.includes('Donations')) options.push('Donation')
  const donating = all.map((t) => /Donating to (.+)$/.exec(t)?.[1]?.trim()).find(Boolean)
  return { options, ngo: donating ?? null }
}

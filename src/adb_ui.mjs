/**
 * Phone screen reading without Artemis: `adb exec-out uiautomator dump` gives the screen as XML. Use it when Artemis is not
 * available to see what is on the phone and where to tap. Pure parsing here; the adb calls take an injected `exec`.
 */
const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? ''
const unescapeXml = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

export function parseUiDump(xml) {
  return [...xml.matchAll(/<node\b[^>]*>/g)].map((m) => {
    const tag = m[0]
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(attr(tag, 'bounds'))
    const bounds = b ? { x1: +b[1], y1: +b[2], x2: +b[3], y2: +b[4] } : null
    return {
      text: unescapeXml(attr(tag, 'text')),
      resourceId: attr(tag, 'resource-id'),
      contentDesc: unescapeXml(attr(tag, 'content-desc')),
      className: attr(tag, 'class'),
      clickable: attr(tag, 'clickable') === 'true',
      bounds,
      center: bounds ? { x: Math.round((bounds.x1 + bounds.x2) / 2), y: Math.round((bounds.y1 + bounds.y2) / 2) } : null
    }
  })
}

/** The first node matching {text (string or regex), id, desc}; null when none. */
export function findNode(nodes, { text, id, desc } = {}) {
  const same = (want, have) => (want instanceof RegExp ? want.test(have) : have === want)
  return nodes.find((n) => n.bounds && (text === undefined || same(text, n.text)) && (id === undefined || n.resourceId === id) && (desc === undefined || same(desc, n.contentDesc)) && (text !== undefined || id !== undefined || desc !== undefined)) ?? null
}

/** Plain lines for a person: top to bottom, what is written and what can be tapped (with the tap point). */
export function describeScreen(nodes, { width = 1080, height = 2400 } = {}) {
  return nodes
    .filter((n) => n.bounds && (n.text || n.contentDesc) )
    .sort((a, b) => a.bounds.y1 - b.bounds.y1 || a.bounds.x1 - b.bounds.x1)
    .map((n) => {
      const label = n.text || n.contentDesc
      const where = `${Math.round((n.center.x / width) * 100)}% across, ${Math.round((n.center.y / height) * 100)}% down`
      return n.clickable ? `"${label}" (tap at ${n.center.x},${n.center.y}; ${where})` : `"${label}" (${where})`
    })
}

/** The current screen as nodes. Throws with what to check when adb cannot read it. */
export async function dumpScreen({ exec, serial }) {
  const { stdout, code } = await exec('adb', ['-s', serial, 'exec-out', 'uiautomator', 'dump', '/dev/tty'])
  if (code !== 0 || !stdout.includes('<hierarchy')) throw new Error(`Could not read the phone screen (${stdout.trim().slice(0, 80)}). Check the USB cable, that the phone is unlocked and that USB debugging is on.`)
  return parseUiDump(stdout)
}

export async function tapNode({ exec, serial, node }) {
  if (!node?.center) throw new Error('That element has no position on the screen')
  const r = await exec('adb', ['-s', serial, 'shell', 'input', 'tap', String(node.center.x), String(node.center.y)])
  if (r.code !== 0) throw new Error(`Tap failed: ${r.stdout.trim().slice(0, 80)}`)
}

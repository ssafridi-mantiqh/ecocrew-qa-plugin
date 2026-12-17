/**
 * Export checks for the dashboard widgets: the file downloads, it is a table, its Total row equals the sum of its rows,
 * and the totals the page shows next to the Export button equal the file. Parsing and judging are pure and tested offline.
 * The exports are HTML tables saved as .xls (OBSERVED), so no spreadsheet library is needed.
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

/** A number from "15", "₹ 1,008.00" (with non-breaking spaces); null for anything else. */
export function toNumber(text) {
  const t = String(text).replace(/[ \s₹,]/g, '')
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null
}

const decode = (s) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#8377;/g, '₹').trim()

/** {headers, rows, total} from an HTML table (a row whose first cell is "Total" is the total); null when there is no table. */
export function parseExportHtml(text) {
  if (!/<table/i.test(text)) return null
  const rows = [...text.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => decode(c[1])))
  if (!rows.length) return null
  const [headers, ...body] = rows
  const total = body.find((r) => /^total$/i.test(r[0])) ?? null
  return { headers, rows: body.filter((r) => r !== total), total }
}

/** {orders, value} from card text such as "Total B2B orders : 3 Total orders value : ₹ 330.00"; null when the card has no such totals. */
export function parseCardTotals(text) {
  const orders = /Total[^:|]*orders\s*:\s*([\d,]+)/i.exec(text)
  const value = /Total orders value\s*:\s*₹?\s*([\d,.]+)/i.exec(text)
  return orders && value ? { orders: toNumber(orders[1]), value: toNumber(value[1]) } : null
}

/** True when the widget itself says there is no data (its Export button then has nothing to export). */
export function cardHasNoData(text) {
  return /\bNo data\b/i.test(String(text))
}

const near = (a, b) => Math.abs(a - b) < 0.005
/** A Total of rounded rows: each shown value is off by at most 0.005, so paise may drift that much per row; whole numbers must add up exactly. */
const addsUp = (total, values) => {
  const off = Math.abs(total - values.reduce((a, b) => a + b, 0))
  return off < ([total, ...values].every(Number.isInteger) ? 0.005 : 0.005 * (values.length + 1) + 1e-6)
}

/** Problems found in one exported file. */
export function judgeExport({ widget, filename, size, table, card = null }) {
  if (size === 0) return [`${widget}: ${filename} is an empty file`]
  if (!table) return [`${widget}: ${filename} contains no table`]
  const out = []
  if (table.total) {
    table.headers.forEach((h, i) => {
      if (i === 0) return
      const values = table.rows.map((r) => toNumber(r[i]))
      const totalValue = toNumber(table.total[i])
      if (totalValue === null || values.some((v) => v === null) || !values.length) return
      const sum = values.reduce((a, b) => a + b, 0)
      if (!addsUp(totalValue, values)) out.push(`${widget}: column "${h}": Total row says ${totalValue} but the rows add up to ${Math.round(sum * 100) / 100}`)
    })
  }
  if (card && table.total) {
    const col = (re) => table.headers.findIndex((h) => re.test(h))
    const o = col(/total no\. of orders/i)
    const v = col(/total orders value/i)
    if (o > 0 && toNumber(table.total[o]) !== null && toNumber(table.total[o]) !== card.orders) out.push(`${widget}: the screen shows ${card.orders} orders but the export totals ${toNumber(table.total[o])}`)
    if (v > 0 && toNumber(table.total[v]) !== null && !near(toNumber(table.total[v]), card.value)) out.push(`${widget}: the screen shows ${card.value} as the orders value but the export totals ${toNumber(table.total[v])}`)
  }
  return out
}

function CARD_TEXT(button) {
  let e = button
  for (let k = 0; k < 6 && e; k++, e = e.parentElement) {
    const t = e.innerText.replace(/\s+/g, ' ')
    if (t.length > 25 && (e.querySelectorAll('button').length < 6)) return t
  }
  return ''
}

/** The whole card around the button (its header and body), without reaching a neighbour: the widest ancestor holding at most 10 buttons (a card has Refresh, Export and table paging; its parent holds dozens). */
function CARD_FULL_TEXT(button) {
  let best = ''
  for (let e = button, k = 0; e && k < 8; k++, e = e.parentElement) {
    if (e.querySelectorAll('button').length > 10) break
    best = e.innerText.replace(/\s+/g, ' ')
  }
  return best
}

/**
 * Clicks each Export button on the dashboard, saves the file under outDir, and judges it. Read-only for the server.
 * Returns the problems; s.exportStats has the trail (what was exported, what was skipped).
 */
export async function checkDashboardExports(s, { outDir, max = 40 } = {}) {
  const problems = []
  const stats = { exported: [], skipped: [], silentNoData: [] }
  mkdirSync(outDir, { recursive: true })
  await s.goto('/dashboard')
  const buttons = s.page.locator('main button', { hasText: /^\s*Export\s*$/ })
  for (let waited = 0; waited < 30000 && (await buttons.count()) === 0; waited += 1000) await s.page.waitForTimeout(1000)
  // the cards fill in one after another: wait until nothing on the page is loading (3 quiet reads in a row), at most 60 s
  for (let quiet = 0, waited = 0; quiet < 3 && waited < 60000; waited += 1000) {
    await s.page.waitForTimeout(1000)
    quiet = (await s.page.locator('main .ant-spin-spinning, main .ant-skeleton-active, main [class*="animate-pulse"]').count()) === 0 ? quiet + 1 : 0
  }
  await s.page.waitForTimeout(3000)
  const total = Math.min(await buttons.count(), max)
  for (let i = 0; i < total; i++) {
    const button = buttons.nth(i)
    const cardText = await button.evaluate(CARD_TEXT)
    const widget = `export ${i + 1} (${cardText.replace(/Refresh|Export|Select warehouse/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'widget'})`
    if (await button.isDisabled()) { stats.skipped.push(`${widget}: button disabled (no data)`); continue }
    const fullText = await button.evaluate(CARD_FULL_TEXT)
    const noData = cardHasNoData(cardText) || cardHasNoData(fullText)
    try {
      const click = () => Promise.all([s.page.waitForEvent('download', { timeout: noData ? 6000 : 15000 }), button.click()])
      // a card can still be filling in when its button is first pressed, so a widget with data gets one more try before it counts as a failure
      const [download] = noData ? await click() : await click().catch(async () => { await s.page.waitForTimeout(5000); return click() })
      const file = join(outDir, `${i + 1}-${download.suggestedFilename().replace(/[^\w. -]/g, '_')}`)
      await download.saveAs(file)
      const { readFileSync, statSync } = await import('node:fs')
      const size = statSync(file).size
      const table = parseExportHtml(readFileSync(file, 'utf8'))
      stats.exported.push(`${widget}: ${download.suggestedFilename()}, ${size} bytes, ${table ? `${table.rows.length} rows${table.total ? ' + total' : ''}` : 'no table'}`)
      problems.push(...judgeExport({ widget, filename: download.suggestedFilename(), size, table, card: parseCardTotals(cardText) }))
    } catch (err) {
      if (noData) {
        // the widget shows "No data": nothing to export. The button stays enabled and says nothing (OBSERVED), which is a note, not a failure
        stats.skipped.push(`${widget}: widget shows "No data"; the button did nothing and gave no message`)
        stats.silentNoData.push(widget)
      } else {
        stats.skipped.push(`${widget}: no download after 2 tries`)
        problems.push(`${widget}: the widget has data but Export produced no file after 2 tries (about 35 s). The card reads: "${fullText.slice(0, 160)}"`)
      }
    }
    await s.page.waitForTimeout(500)
  }
  s.exportStats = stats
  return problems
}

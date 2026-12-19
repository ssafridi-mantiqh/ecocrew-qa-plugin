/**
 * Turns a finished run into bugs.csv in the team bug-sheet format. The tool never talks to Google Sheets: the agent shows the rows
 * to the tester, asks where they go, and appends them with its own Sheets plugin after approval.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { redact } from './state.mjs'
import { maskPersonal } from './mask.mjs'

export const BUG_COLUMNS = ['ID', 'Priority', 'Title', 'Module / App', 'Status', 'Steps to reproduce', 'Expected', 'Actual', 'Evidence (chain / where)', 'Notes']

const P1 = /another city|other cit|cross-city|read .* data|unauthori[sz]ed|leak|\b5\d\d\b|server error|forbidden.*but|permission|can still (open|read|see)/i

/** A starting priority from the wording of the problem. A person confirms it. */
export function suggestPriority(text) {
  return P1.test(String(text)) ? 'P1' : 'P2'
}

function clean(text, secrets) {
  return maskPersonal(secrets.filter((s) => s && s.length >= 4).reduce((t, s) => t.split(s).join('[redacted]'), redact(String(text ?? ''))))
}

/** A chain step title without its ": expect empty" tail: the sheet reader needs the claim, not the operator. */
export const stripExpect = (t) => String(t ?? '').replace(/:\s*expect\s+[\w-]+/g, '').trim()

const norm = (t) => stripExpect(t).toLowerCase().replace(/\s+/g, ' ').trim()

const ID = /\b(?=[0-9a-f]*\d)[0-9a-f]{6,}\b|\b\d{4,}\b/

/**
 * The Actual column: "<explain>. found: a, b, c" with findings of the same shape (same sentence, another id) folded into one line
 * with the count and the first three ids, so 18 copies of one sentence read as one.
 */
export function summarizeActual(detail) {
  const text = stripExpect(detail)
  const m = /^(.*?\.)\s*found: (.*)$/s.exec(text)
  if (!m) return text
  // shortcut: findings are split at ", " before a capital; one that itself holds ", Capital" splits in two (harmless: it only shows twice)
  const groups = new Map()
  for (const item of m[2].split(/, (?=[A-Z])/)) {
    const shape = item.replace(new RegExp(ID.source, 'g'), '<id>')
    if (!groups.has(shape)) groups.set(shape, [])
    groups.get(shape).push(item)
  }
  const lines = [...groups].map(([shape, items]) => {
    if (items.length <= 3) return items.join('; ')
    const ids = items.slice(0, 3).map((i) => ID.exec(i)?.[0]).filter(Boolean)
    return `${items.length}x ${shape} (first: ${ids.join(', ')})`
  })
  return `${m[1]} Found:\n- ${lines.join('\n- ')}`
}

/**
 * How to repeat a chain's failure. When the chain took inputs (a city, an order, ...), the run's saved inputs are named, so the same
 * values are used again: `--inputs <runId>` reads the run's inputs.json. Mobiles show their last 4 digits only.
 */
function reproduceSteps({ url, chainId, step, chain, state }) {
  const ids = chain?.inputs ?? []
  const used = ids.filter((id) => state.inputs?.[id] !== undefined).map((id) => `${id}=${state.inputs[id].value}`)
  if (!used.length) return `1) Open ${url}. 2) Run: ecocrew test --id ${chainId} (step ${step}).`
  return `1) Open ${url}. 2) Run: ecocrew test --id ${chainId} --inputs ${state.runId} (step ${step}). Inputs: ${used.join(', ')}.`
}

/** Rows (objects keyed by BUG_COLUMNS) for failed steps and error-level network findings. `existing` is a parsed sheet export. */
export function buildBugRows({ state, existing = [], includeKnown = false, secrets = [] }) {
  const meta = Object.fromEntries((state.chainMeta ?? []).map((c) => [c.id, c]))
  const url = state.config?.env?.adminUrl ?? ''
  const wanted = (state.steps ?? []).filter((s) => s.status === 'fail' || (includeKnown && s.status === 'known'))
  const raw = wanted.map((s) => {
    const chainId = s.id.split(':')[0]
    const chain = meta[chainId]
    const area = chain ? `Web Admin (${chain.connects.join('; ')})` : 'Web Admin'
    const detail = clean(s.detail, secrets)
    const edge = /^edgecase:(b2c|b2b):(.+)$/.exec(s.id)
    if (edge) {
      // a tester's own edge case: report their wording, and how to run the flow again
      const parts = /^Edge case \S+ failed\. Expected: (.*?) \| Actual: (.*)$/s.exec(detail)
      const expected = parts?.[1] ?? ''
      const actual = parts?.[2] ?? detail
      return {
        Priority: suggestPriority(detail),
        Title: stripExpect(clean(s.title, secrets)),
        'Module / App': `Order flow (${edge[1]})`,
        'Steps to reproduce': `1) Open ${url}. 2) Run: ecocrew order ${edge[1]} with edge case "${edge[2]}" in ecocrew.edgecases.yaml.`,
        Expected: stripExpect(clean(expected || `${s.title} passes.`, secrets)),
        Actual: actual,
        'Evidence (chain / where)': [`edge case ${edge[2]}`, `run ${state.runId}`, ...(s.evidence ?? []).map((e) => clean(e, secrets))].join('; '),
        known: s.status === 'known'
      }
    }
    return {
      Priority: suggestPriority(detail),
      Title: stripExpect(clean(s.title, secrets)),
      'Module / App': area,
      'Steps to reproduce': reproduceSteps({ url, chainId, step: s.id, chain, state }),
      Expected: `${stripExpect(clean(s.title, secrets))} passes.`,
      Actual: summarizeActual(detail),
      'Evidence (chain / where)': [`chain ${chainId}`, `run ${state.runId}`, ...(s.evidence ?? []).map((e) => clean(e, secrets))].join('; '),
      known: s.status === 'known'
    }
  })
  for (const f of (state.network?.findings ?? []).filter((x) => x.severity === 'error' && !/simulated by ecocrew-qa/.test(String(x.detail)))) {
    const detail = clean(`${f.kind}: ${f.detail}`, secrets)
    raw.push({
      Priority: suggestPriority(detail),
      Title: `Backend error on ${clean(f.endpoint, secrets)}`,
      'Module / App': 'Web Admin API',
      'Steps to reproduce': `1) Open ${url}. 2) Use the page that calls ${clean(f.endpoint, secrets)}. See network.json in run ${state.runId}.`,
      Expected: 'The call succeeds.',
      Actual: detail,
      'Evidence (chain / where)': `network.json; run ${state.runId}`
    })
  }
  let next = Math.max(0, ...existing.map((r) => Number(/^B(\d+)$/.exec(r.ID ?? '')?.[1] ?? 0))) + 1
  return raw.map((r) => {
    const dup = existing.find((e) => norm(e.Title) === norm(r.Title))
    const notes = [`Priority is a suggestion from the wording; a person confirms it.`, r.known ? 'Known issue (the owner said this is work in progress).' : null, dup ? `possible duplicate of ${dup.ID}` : null].filter(Boolean).join(' ')
    const row = { ID: `B${String(next++).padStart(2, '0')}`, ...r, Status: 'New', Notes: notes }
    delete row.known
    return Object.fromEntries(BUG_COLUMNS.map((c) => [c, row[c] ?? '']))
  })
}

const quote = (v) => (/[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))

export function toCsv(rows) {
  return [BUG_COLUMNS.join(','), ...rows.map((r) => BUG_COLUMNS.map((c) => quote(r[c] ?? '')).join(','))].join('\n') + '\n'
}

/** Minimal CSV reader (quotes, commas and newlines inside quotes) returning objects keyed by the header row. */
export function parseCsv(text) {
  const table = []
  let row = []
  let cell = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"') q = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some((c) => c !== '')) table.push(row)
      row = []
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some((c) => c !== '')) table.push(row) }
  const [head, ...rest] = table
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])))
}

/** The next free B<n> id given the rows already in a sheet or file. */
const nextId = (rows) => `B${String(Math.max(0, ...rows.map((r) => Number(/^B(\d+)$/.exec(r.ID ?? '')?.[1] ?? 0))) + 1).padStart(2, '0')}`

/** Appends rows to a bugs CSV, writing the header when the file is new. */
export function appendBugRows(file, rows) {
  const had = existsSync(file)
  const text = toCsv(rows)
  appendFileSync(file, had ? text.slice(text.indexOf('\n') + 1) : text)
}

/**
 * End of a run: shows the bugs found and writes runs/<runId>/bugs.csv. save: 'ask' (a terminal: only after a yes), 'yes' (no question:
 * --save-bugs, or no terminal so an agent never waits on stdin) or 'no' (--no-save-bugs). Nothing is sent anywhere.
 */
export async function offerBugs({ state, runDir, confirm, secrets = [], log = console.log, save = 'ask' }) {
  const rows = buildBugRows({ state, secrets })
  if (!rows.length) return 0
  log(`\n${rows.length} possible bug(s) found in this run:`)
  for (const r of rows) log(`  ${r.ID} ${r.Priority}  ${r.Title}`)
  const later = `Not saved. Run "ecocrew bug --from ${state.runId}" to save bugs.csv.`
  if (save === 'no') { log(later); return 0 }
  if (save === 'ask' && !(await confirm('Save them to a bugs file you can add to your bug sheet?'))) { log(later); return 0 }
  const out = join(runDir, 'bugs.csv')
  writeFileSync(out, toCsv(rows))
  log(`Saved to ${out}. Add the rows to your bug sheet (same columns). Nothing was sent anywhere.`)
  return rows.length
}

/** `bug add`: asks about a bug the tester found by hand and appends one row to `file`. ask(question, default) returns the answer. */
export async function addManualBug({ ask, file, existing = [], secrets = [] }) {
  const need = async (q) => { for (;;) { const a = String(await ask(q, '')).trim(); if (a) return a } }
  const title = await need('What is the bug? (one line)')
  const app = String(await ask('Where? (e.g. User App > Business Home)', '')).trim()
  const steps = await need('Steps to reproduce')
  const expected = await need('What should happen?')
  const actual = await need('What happens instead?')
  const guess = suggestPriority(`${title} ${actual}`)
  const pick = String(await ask('Priority P1 (data/security/payments), P2, P3 (cosmetic)', guess)).trim().toUpperCase()
  const notes = String(await ask('Notes (optional)', '')).trim()
  const known = [...existing, ...(existsSync(file) ? parseCsv(readFileSync(file, 'utf8')) : [])]
  const dup = known.find((e) => norm(e.Title) === norm(title))
  const row = {
    ID: nextId(known), Priority: /^P[123]$/.test(pick) ? pick : guess, Title: title, 'Module / App': app, Status: 'New',
    'Steps to reproduce': steps, Expected: expected, Actual: actual, 'Evidence (chain / where)': 'Manual find by tester',
    Notes: [notes, dup ? `possible duplicate of ${dup.ID}` : null].filter(Boolean).join(' ')
  }
  const clean1 = Object.fromEntries(BUG_COLUMNS.map((c) => [c, clean(row[c] ?? '', secrets)]))
  appendBugRows(file, [clean1])
  return clean1
}

/**
 * Personal details out of what a tester shares: report.md, report.html and bugs.csv.
 * Order lists, user lists and warehouse pages show real customers' and staff's names and full mobile numbers, and the
 * checks quote them when two screens disagree. These rules keep the finding readable without the person:
 *  - an Indian mobile number keeps its last 4 digits (xxxxxx3210), whatever its spacing or +91 / 0 prefix;
 *  - an email address keeps its first letter and its domain (r***@mail.test);
 *  - a quoted name next to a person word (user, customer, executive, manager, driver) becomes its initials ("R. K.").
 *    Every quoted value in that same finding is masked too, since a comparison names the other side without the word
 *    ("... name "A" but the API has "B""). When two different names give the same initials, they are numbered
 *    ("R. K. (1)", "R. K. (2)"), so a mismatch still reads as one.
 * QA test data stays readable: names starting with QA- and emails at example.com / example.org or starting with qa-.
 * Run state (run_state.json) is not masked: a resumed run needs the values it read.
 */

const PHONE = /(?<![\w+])(?:\+91[\s-]?|91[\s-]?|0)?[6-9](?:[ -]?\d){9}(?![\w])/g
const EMAIL = /\b([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g
// a person word straight before a quoted value: `user "A"`, `customer "A"`, `delivery executive "A"`, `Username: "A"`
const PERSON_QUOTE = /\b(?:users?|user ?name|customers?|executives?|managers?|drivers?|contact person)\s*:?\s*"/i
// "name" alone is a person only in a finding about a user, customer, executive or manager (not a product, brand or mode)
const NAME_QUOTE = /\bnames?\b[^"\n]{0,20}"/i // name "A", name: entered "A"
const PERSON_CONTEXT = /\b(?:users?|customers?|executives?|managers?|drivers?|profile)\b/i
const QUOTED = /"([^"\n]*)"/g
const SEGMENT = /(\n|; | \| )/ // findings are joined by "; ", Markdown table cells by " | "

const isQa = (v) => /^qa[-_ ]/i.test(v.trim())
const isBlank = (v) => !v.trim() || /^-+$/.test(v.trim())

/** xxxxxx3210: the last 4 digits only. */
export function maskPhone(value) {
  const digits = String(value).replace(/\D/g, '')
  return `xxxxxx${digits.slice(-4)}`
}

/** r***@gmail.com, kept whole for QA addresses. */
export function maskEmail(value) {
  const m = /^([^@]+)@(.+)$/.exec(String(value))
  if (!m) return String(value)
  const [, local, domain] = m
  if (/^example\.(com|org)$/i.test(domain) || /^qa[-_.]/i.test(local)) return String(value)
  return `${local[0]}***@${domain}`
}

/** "Ramesh Kumar" -> "R. K."; QA names and blanks ("--", "-") stay as they are. */
export function maskName(value) {
  const v = String(value ?? '')
  if (isBlank(v) || isQa(v)) return v
  // a word with digits (a mobile written after the name) is kept here; the phone rule masks it after
  return v.trim().split(/\s+/).map((w) => (/\d/.test(w) ? w : `${[...w][0].toUpperCase()}.`)).join(' ')
}

function maskPeopleInSegment(segment) {
  const named = PERSON_QUOTE.test(segment) || (NAME_QUOTE.test(segment) && PERSON_CONTEXT.test(segment))
  if (!named) return segment
  const originals = [...segment.matchAll(QUOTED)].map((m) => m[1]).filter((v) => !isBlank(v) && !isQa(v))
  const byMask = new Map()
  for (const o of new Set(originals)) {
    const k = maskName(o)
    byMask.set(k, [...(byMask.get(k) ?? []), o])
  }
  const masked = new Map()
  for (const [k, list] of byMask) list.forEach((o, i) => masked.set(o, list.length > 1 ? `${k} (${i + 1})` : k))
  return segment.replace(QUOTED, (whole, v) => (masked.has(v) ? `"${masked.get(v)}"` : whole))
}

/** Masks phone numbers, emails and people's names in free text (a report, a finding, a CSV cell). */
export function maskPersonal(text) {
  const s = String(text ?? '')
  const people = s.split(SEGMENT).map((part, i) => (i % 2 ? part : maskPeopleInSegment(part))).join('')
  return people.replace(EMAIL, (whole) => maskEmail(whole)).replace(PHONE, (whole) => maskPhone(whole))
}

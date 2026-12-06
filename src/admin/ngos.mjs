/** Master directory > NGOs against Settlements > NGO payments: the same NGOs, with the same contact details. Read-only. */
import { readTable } from './payments.mjs'

/** Every NGO in the master list as {name, mobile, email, visible}. Columns (2026-12-06): Sl No., Name, Mobile number, Email Id, Area of service, Visibility, Actions. */
export async function readNgoDirectory(s) {
  return (await readTable(s, '/master-directory/NGOs')).filter((c) => c[1]).map((c) => ({ name: c[1], mobile: c[2], email: c[3], visible: c[5] === 'ON' }))
}

/** Every NGO in Settlements > NGO payments as {name, mobile, email}. Columns (2026-12-06): Sl No., NGO name, Paid, Pending, Mobile number, Email id, Actions. */
export async function readNgoPaymentList(s) {
  return (await readTable(s, '/settlements/NGO-payments')).filter((c) => c[1]).map((c) => ({ name: c[1], mobile: c[4], email: c[5] }))
}

/** For each NGO named on both screens, what differs in mobile or email. Empty when they agree (compared case-insensitively). */
export function judgeNgoContacts(directory, payments) {
  const problems = []
  const norm = (v) => String(v ?? '').trim().toLowerCase()
  for (const p of payments) {
    const d = directory.find((x) => norm(x.name) === norm(p.name))
    if (!d) continue
    if (norm(d.mobile) !== norm(p.mobile)) problems.push(`${p.name}: mobile is ${d.mobile} in Master directory and ${p.mobile} in NGO payments`)
    if (norm(d.email) !== norm(p.email)) problems.push(`${p.name}: email is ${d.email} in Master directory and ${p.email} in NGO payments`)
  }
  return problems
}

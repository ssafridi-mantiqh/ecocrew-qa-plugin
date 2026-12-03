/** Customer issues: the admin's sidebar entry that hands a Super Admin over to the separate Customer Support (CS) app. */

/** Never let a token reach a log, evidence or error: the value of any token query parameter is replaced. */
export const redactToken = (text) => String(text ?? '').replace(/([?&]token=)[^&\s"']*/gi, '$1<redacted>')

/** Judges the sidebar link and where following it landed. Pure: works on strings only. Returns problems (empty = fine). */
export function judgeCsHandoff({ href, landedUrl, adminHost }) {
  if (!href) return ['The sidebar has no "Customer issues" link for this admin']
  let link
  try { link = new URL(href) } catch { return [`The "Customer issues" link is not a valid address: ${redactToken(href)}`] }
  const problems = []
  if (link.host === adminHost) problems.push('The "Customer issues" link points back at the admin itself, not the Customer Support app')
  if (!link.pathname.endsWith('/access-check')) problems.push(`The "Customer issues" link goes to ${link.host}${link.pathname}, expected an /access-check address`)
  if (!link.searchParams.get('token')) problems.push('The "Customer issues" link carries no token query parameter, so the Customer Support app cannot know who you are')
  if (!landedUrl) return [...problems, 'The Customer Support app did not open']
  let landed
  try { landed = new URL(landedUrl) } catch { return [...problems, `The Customer Support app opened an invalid address: ${redactToken(landedUrl)}`] }
  if (/\/auth\/sign-in/.test(landed.pathname)) problems.push(`Following "Customer issues" ends at the Customer Support sign-in page (${landed.host}/auth/sign-in) instead of a signed-in screen: the admin-to-CS sign-in handoff did not hold`)
  return problems
}

/** Reads the sidebar link as the admin, follows it in a new tab and returns the problems. The token is never logged. */
export async function checkCustomerIssuesHandoff(session) {
  await session.goto('/dashboard')
  const href = await session.page.evaluate(() => [...document.querySelectorAll('aside a')].find((a) => /Customer issues/.test(a.innerText))?.href ?? null)
  const adminHost = new URL(session.baseUrl).host
  let landedUrl = null
  if (href) {
    const tab = await session.context.newPage()
    try {
      await tab.goto(href).catch((err) => { throw new Error(redactToken(err?.message ?? err)) })
      // the CS app swaps the token for a session and may redirect to sign-in a moment later
      await tab.waitForTimeout(8000)
      landedUrl = tab.url()
    } finally {
      await tab.close()
    }
  }
  return judgeCsHandoff({ href, landedUrl, adminHost })
}

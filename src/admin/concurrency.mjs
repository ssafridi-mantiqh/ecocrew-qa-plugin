/**
 * Two admins editing the same record (an executive comment labelled QA-<run>-comment). Both open its Edit dialog while it still holds the original
 * message, the first saves, then the second saves. Nothing here decides which behaviour the product should have beyond two rules: the page must not
 * crash, and the first admin's saved edit must not vanish without the second admin being told (a conflict message, a refusal, or a refreshed form).
 */
import { CLICK_COMMENT_ACTION, openComments } from './crud.mjs'
import { NotApplicable } from '../not-applicable.mjs'

/**
 * Classifies what happened. a/b: {message, saved: {closed, notice}} for the first and second save; finalMessage: what a fresh page load shows;
 * crashed: the page showed an error or went blank. Returns {outcome, problems}.
 */
export function judgeConcurrentEdit({ a, b, finalMessage, crashed }) {
  const problems = []
  if (crashed) problems.push('The page crashed or went blank when the second admin saved')
  if (finalMessage !== a.message && finalMessage !== b.message) {
    problems.push(`The comment shows "${finalMessage}" after both saves: neither admin's edit`)
    return { outcome: 'neither', problems }
  }
  if (finalMessage === b.message) {
    const told = /conflict|changed|updated by|already|refresh|stale|modified|outdated/i.test(b.saved.notice ?? '')
    if (!told) problems.push(`The second admin's save silently replaced the first admin's edit ("${a.message}"): no conflict message was shown`)
    return { outcome: told ? 'last-write-wins-with-warning' : 'last-write-wins-silent', problems }
  }
  // the first edit survived: the second save was refused or ignored; that is only fine if the second admin was told
  const told = !b.saved.closed || !!(b.saved.notice ?? '').trim()
  if (!told) problems.push('The second admin\'s save was dropped and the dialog closed with no message')
  return { outcome: told ? 'second-save-refused' : 'second-save-dropped-silently', problems }
}

async function openEdit(s, label) {
  await openComments(s)
  if (!(await s.page.evaluate(CLICK_COMMENT_ACTION, { label, edit: true }))) throw new NotApplicable(`${s.persona} cannot see the comment "${label}" to edit it`)
  await s.page.waitForSelector('#ECommentsForm_msg', { timeout: 15000 })
  await s.page.waitForTimeout(800)
}

async function save(s, message) {
  await s.page.locator('#ECommentsForm_msg').fill(message)
  const notices = []
  const watch = async () => { notices.push(...(await s.page.locator('.ant-message, .ant-notification').allInnerTexts().catch(() => []))) }
  await s.page.locator('[role="dialog"]').getByRole('button', { name: 'EDIT' }).click()
  for (let i = 0; i < 6; i++) { await s.page.waitForTimeout(500); await watch() }
  const closed = (await s.page.locator('[role="dialog"]:visible').count()) === 0
  return { closed, notice: [...new Set(notices.map((n) => n.replace(/\s+/g, ' ').trim()).filter(Boolean))].join(' | ') }
}

/**
 * CHANGES DATA (the run's QA comment only): `first` and `second` are two sessions. Returns {outcome, problems, observed} where observed is a sentence for the report.
 * The caller's cleanup deletes the comment.
 */
export async function concurrentEditComment(first, second, { label, startMessage, messageA, messageB }) {
  await openEdit(first, label)
  await openEdit(second, label)
  const a = { message: messageA, saved: await save(first, messageA) }
  const b = { message: messageB, saved: await save(second, messageB) }
  const crashed = await second.page.evaluate(() => !document.querySelector('main') || /something went wrong|unexpected error/i.test(document.body.innerText)).catch(() => true)
  await openComments(first)
  const finalMessage = await first.page.evaluate(({ label }) => {
    const row = [...document.querySelectorAll('main tbody tr.ant-table-row')].find((r) => r.querySelectorAll('td')[1]?.innerText.trim() === label)
    return row?.querySelectorAll('td')[3]?.innerText.replace(/\s+/g, ' ').trim() ?? null
  }, { label })
  const verdict = judgeConcurrentEdit({ a, b, finalMessage, crashed })
  return { ...verdict, observed: `first save ${a.saved.closed ? 'closed the dialog' : 'left it open'}${a.saved.notice ? ` (${a.saved.notice})` : ''}; second save ${b.saved.closed ? 'closed the dialog' : 'left it open'}${b.saved.notice ? ` (${b.saved.notice})` : ''}; final message "${finalMessage}" (${verdict.outcome})` }
}

/** Feeds: categories with their post counts and each category's posts, against the API the pages load. Read-only. */
import { NotApplicable } from '../not-applicable.mjs'
import { capturePageApi, readTableRows } from './pageapi.mjs'

const num = (v) => Number(String(v ?? '').replace(/,/g, ''))

/** {categories, posts} from the cards ("4 | Total no. of categories | 71 | Total no. of posts"). */
export function parseFeedCards(text) {
  const card = (label) => { const m = new RegExp(`([\\d,]+) \\| ${label}`).exec(text); return m ? num(m[1]) : undefined }
  return { categories: card('Total no\\. of categories'), posts: card('Total no\\. of posts') }
}

/**
 * Cards against total/totalpost, every category's count against totalpost (body: all categories), and the table rows
 * ([Sl, Name, Posts, Visibility, Actions]) against the API page they came from (pageRows, default all).
 */
export function judgeFeedCategories(body, cards, uiRows, pageRows = body.result ?? []) {
  const cats = body.result ?? []
  const problems = []
  if (cards.categories !== body.total) problems.push(`Feeds card "Total no. of categories" shows ${cards.categories} but the API total is ${body.total}`)
  if (cards.posts !== body.totalpost) problems.push(`Feeds card "Total no. of posts" shows ${cards.posts} but the API totalpost is ${body.totalpost}`)
  const sum = cats.reduce((t, c) => t + num(c.count), 0)
  if (cats.length === body.total && sum !== body.totalpost) problems.push(`Feed category post counts add up to ${sum} but totalpost is ${body.totalpost}`)
  if (uiRows.length !== pageRows.length) problems.push(`The Feeds table shows ${uiRows.length} categories but the API has ${pageRows.length}`)
  const byName = new Map(uiRows.map((r) => [r[1], r]))
  for (const c of pageRows) {
    const row = byName.get(c.name)
    if (!row) problems.push(`Feed category "${c.name}" is in the API but not in the table`)
    else if (num(row[2]) !== num(c.count)) problems.push(`Feed category "${c.name}": the table shows ${row[2]} posts but the API count is ${num(c.count)}`)
  }
  return problems
}

/** One category's posts (/feeds/:id, all of them): as many as the category count says, each of this category with text and an image. */
export function judgeFeedPosts(category, posts) {
  const problems = []
  if (num(posts.total) !== num(category.count)) problems.push(`Feed category "${category.name}" says ${num(category.count)} posts but its posts API has ${posts.total}`)
  for (const p of posts.data ?? []) {
    if (p.fc_name !== category.name) problems.push(`A post on "${category.name}" belongs to category "${p.fc_name}"`)
    if (!String(p.description ?? '').trim()) problems.push(`A post on "${category.name}" has no text`)
    if (!(p.image ?? []).some((i) => i?.image)) problems.push(`A post on "${category.name}" has no image`)
  }
  return problems
}

/** The Feeds categories page and every category's posts page, each against its API. */
export async function checkFeeds(s) {
  const { cats } = await capturePageApi(s, { cats: (u) => u.includes('/feed-category?') }, () => s.goto('/eco-feeds/feeds-category'))
  const body = await cats.refetch({ params: { page: 1, limit: 1000 } })
  if (!(body.result ?? []).length) throw new NotApplicable('There are no feed categories on this environment')
  const text = await s.page.evaluate(() => document.body.innerText.replace(/\n+/g, ' | '))
  const problems = judgeFeedCategories(body, parseFeedCards(text), (cats.body.result ?? []).length ? await readTableRows(s, { minCells: 4 }) : [], cats.body.result ?? [])
  for (const c of body.result) {
    const { posts } = await capturePageApi(s, { posts: (u) => u.includes(`/feeds/${c.id}?`) }, () => s.goto(`/eco-feeds/feed-posts/${c.id}`))
    problems.push(...judgeFeedPosts(c, await posts.refetch({ params: { page: 1, limit: 1000 } })))
  }
  return problems
}

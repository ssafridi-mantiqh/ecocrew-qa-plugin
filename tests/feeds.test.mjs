import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseFeedCards, judgeFeedCategories, judgeFeedPosts } from '../src/admin/feeds.mjs'

const body = { total: 2, totalpost: 5, result: [{ id: 'c1', name: 'Recycling', count: '3', status: true }, { id: 'c2', name: 'Facts', count: '2', status: true }] }

test('parseFeedCards reads the two cards', () => {
  assert.deepEqual(parseFeedCards('4 | Total no. of categories | 71 | Total no. of posts | Feeds Categories'), { categories: 4, posts: 71 })
})

test('judgeFeedCategories: cards = API totals, counts add up to totalpost, table = API rows', () => {
  const ui = [['1', 'Recycling', '3', '', 'View'], ['2', 'Facts', '2', '', 'View']]
  assert.deepEqual(judgeFeedCategories(body, { categories: 2, posts: 5 }, ui), [])
  assert.deepEqual(judgeFeedCategories({ ...body, totalpost: 6 }, { categories: 3, posts: 5 }, [['1', 'Recycling', '4', '', 'View']]), [
    'Feeds card "Total no. of categories" shows 3 but the API total is 2',
    'Feeds card "Total no. of posts" shows 5 but the API totalpost is 6',
    'Feed category post counts add up to 5 but totalpost is 6',
    'The Feeds table shows 1 categories but the API has 2',
    'Feed category "Recycling": the table shows 4 posts but the API count is 3',
    'Feed category "Facts" is in the API but not in the table'
  ])
})

test('judgeFeedPosts: a category page holds its count of posts, each of that category with text and an image', () => {
  const post = (over) => ({ id: 'p', fc_name: 'Recycling', description: 'Reuse it', image: [{ image: 'a.png' }], ...over })
  assert.deepEqual(judgeFeedPosts(body.result[0], { total: 3, data: [post(), post(), post()] }), [])
  assert.deepEqual(judgeFeedPosts(body.result[0], { total: 2, data: [post({ fc_name: 'Facts' }), post({ description: ' ', image: [] })] }), [
    'Feed category "Recycling" says 3 posts but its posts API has 2',
    'A post on "Recycling" belongs to category "Facts"',
    'A post on "Recycling" has no text',
    'A post on "Recycling" has no image'
  ])
})

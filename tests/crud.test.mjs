import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeCommentData, parseCommentRows, judgeRecord, makeRoleData, MASTER_RECORDS, masterRecordNames, judgeMasterList, deleteMasterRecords, masterListRoom } from '../src/admin/crud.mjs'

test('the throwaway comment and role are named after the run so a leftover can be found and cleanup is deterministic', () => {
  const c = makeCommentData('run-20261203-abc123')
  assert.equal(c.label, 'QA-abc123-comment')
  assert.notEqual(c.message, c.editedMessage)
  assert.match(c.color, /^#[0-9a-f]{6}$/i)
  assert.notEqual(c.color, '#000000') // the colour input starts black and the form refuses an untouched colour
  const r = makeRoleData('run-20261203-abc123')
  assert.equal(r.name, 'QA-abc123-role')
  assert.ok(r.modules.every((m) => r.addedModules.includes(m)) && r.addedModules.length > r.modules.length)
  assert.deepEqual(makeCommentData('run-x-abc123'), makeCommentData('other-abc123'))
})

test('parseCommentRows reads label, colour and message and skips placeholder rows', () => {
  const rows = [['', '', '', '', ''], ['1', 'Others', '#b38098', 'Unknown reason.', ''], ['9', 'QA-abc123-comment', '#3366cc', 'QA test comment', '']]
  assert.deepEqual(parseCommentRows(rows), [
    { label: 'Others', color: '#b38098', message: 'Unknown reason.' },
    { label: 'QA-abc123-comment', color: '#3366cc', message: 'QA test comment' }
  ])
})

test('judgeRecord is empty when the list shows what was saved (colour case ignored, module order ignored)', () => {
  assert.deepEqual(judgeRecord('Executive comment', { label: 'L', color: '#3366CC', message: 'm' }, { label: 'L', color: '#3366cc', message: 'm' }), [])
  assert.deepEqual(judgeRecord('Role', { name: 'R', modules: ['Feeds', 'Slots'] }, { modules: ['Slots', 'Feeds'] }), [])
})

test('judgeRecord names a record that is not listed and every field that differs', () => {
  assert.deepEqual(judgeRecord('Executive comment', { label: 'L', message: 'm' }, null), ['Executive comment "L" is not in the list'])
  const p = judgeRecord('Executive comment', { label: 'L', color: '#3366cc', message: 'new' }, { label: 'L', color: '#000000', message: 'old' })
  assert.equal(p.length, 2)
  assert.ok(p.some((x) => /message shows "old" but "new" was saved/.test(x)))
  assert.ok(p.some((x) => /color shows "#000000"/.test(x)))
})

test('judgeRecord notices a role edit that was not saved and an extra module', () => {
  assert.equal(judgeRecord('Role', { name: 'R', modules: ['Feeds', 'Slots'] }, { modules: ['Feeds'] }).length, 1)
  assert.equal(judgeRecord('Role', { name: 'R', modules: ['Feeds'] }, { modules: ['Feeds', 'Slots'] }).length, 1)
})

test('master records are named after the run, the edit renames them, and an unknown kind is refused', () => {
  assert.deepEqual(masterRecordNames('run-20261214-abc123', 'faq-category'), { name: 'QA-abc123-faq-category', edited: 'QA-abc123-faq-category-edited' })
  for (const kind of Object.keys(MASTER_RECORDS)) assert.ok(masterRecordNames('r-x', kind).name.startsWith('QA-'))
  assert.throws(() => masterRecordNames('r-x', 'ngo'), /Unknown master record kind "ngo"/)
})

test('judgeMasterList wants the present names listed and the absent ones gone, compared exactly', () => {
  const names = ['Change of plans', 'QA-1-faq-category-edited']
  assert.deepEqual(judgeMasterList('FAQ category', names, { present: ['QA-1-faq-category-edited'], absent: ['QA-1-faq-category'] }), [])
  assert.deepEqual(judgeMasterList('FAQ category', names, { present: ['QA-1-faq-category'], absent: ['QA-1-faq-category-edited'] }), [
    'FAQ category "QA-1-faq-category" is not in the list',
    'FAQ category "QA-1-faq-category-edited" is still in the list'
  ])
})

test('deleteMasterRecords refuses any name that is not a QA- record, before opening a page', async () => {
  await assert.rejects(deleteMasterRecords(null, 'pickup-cancel-reason', ['QA-1-x', 'Change of plans']), /Refusing to delete "Change of plans"/)
})

test('masterListRoom refuses an add when the record could land on a second table page', () => {
  assert.equal(masterListRoom(8, false), null)
  assert.match(masterListRoom(10, false), /fills a table page \(10 rows\)/)
  assert.match(masterListRoom(3, true), /more pages/)
})

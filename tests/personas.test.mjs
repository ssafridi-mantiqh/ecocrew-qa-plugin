import { test } from 'node:test'
import assert from 'node:assert/strict'
import { partitionByPersonas } from '../src/chains/personas.mjs'
import { validateChain } from '../src/chains/load.mjs'
import { selectChains, parseChainsArgs } from '../src/chains/cli.mjs'
import { summarizeChainResults } from '../src/chains/runall.mjs'

const c = (id, personas, extra = {}) => ({ id, title: id, connects: ['roles'], needs: { personas }, steps: [], ...extra })

test('chains whose persona is not configured are SKIPPED with a reason, the rest run', () => {
  const { run, skipped } = partitionByPersonas([c('a', ['superAdmin']), c('b', ['superAdmin', 'subAdmin']), c('d', ['accountsAdmin'])], ['superAdmin'])
  assert.deepEqual(run.map((x) => x.id), ['a'])
  assert.deepEqual(skipped.map((x) => x.id), ['b', 'd'])
  assert.match(skipped[0].reason, /subAdmin/)
  assert.match(skipped[1].reason, /accountsAdmin/)
})

test('tags are optional strings; a non-list is rejected', () => {
  const ok = { id: 'x', kind: 'journey', title: 'x', connects: ['roles'], needs: { personas: ['superAdmin'] }, steps: [{ admin: 'superAdmin', do: 'list' }], tags: ['franchise', 'rbac'] }
  assert.deepEqual(validateChain(ok, ['list']), [])
  assert.match(validateChain({ ...ok, tags: 'franchise' }, ['list']).join(';'), /tags/)
})

test('--tag selects a suite; unknown tag lists the known ones', () => {
  const chains = [c('a', ['superAdmin'], { tags: ['rbac'] }), c('b', ['superAdmin'], { tags: ['franchise'] })]
  assert.deepEqual(selectChains(chains, { tag: 'franchise' }).map((x) => x.id), ['b'])
  assert.throws(() => selectChains(chains, { tag: 'nope' }), /Unknown tag "nope".*franchise.*rbac/)
  assert.equal(parseChainsArgs(['chains', 'run', '--tag', 'rbac']).tag, 'rbac')
})

test('the chain summary shows skipped chains as skipped, never as pass or fail', () => {
  const rows = summarizeChainResults([{ id: 'a:1', status: 'pass' }], ['a', 'b'], [{ id: 'b', reason: 'needs subAdmin' }])
  assert.deepEqual(rows.map((r) => [r.chain, r.result]), [['a', 'pass'], ['b', 'skipped']])
})

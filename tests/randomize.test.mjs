import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveCollection, MATERIAL_POOL } from '../src/randomize.mjs'

test('a fixed material and weight are used as given', () => {
  assert.deepEqual(resolveCollection({ material: 'Steel', weightKg: 3 }), { material: 'Steel', weightKg: 3 })
})

test("'random' picks a pool material and a whole-kg weight from 2 to 9 using the supplied random source", () => {
  const first = resolveCollection({ material: 'random', weightKg: 'random' }, () => 0)
  assert.deepEqual(first, { material: MATERIAL_POOL[0], weightKg: 2 })
  const last = resolveCollection({ material: 'random', weightKg: 'random' }, () => 0.999)
  assert.deepEqual(last, { material: MATERIAL_POOL.at(-1), weightKg: 9 })
})

test('a configured pool replaces the default one', () => {
  assert.equal(resolveCollection({ material: 'random', weightKg: 4, materialPool: ['Cardboard'] }, () => 0.5).material, 'Cardboard')
})

test('the default pool holds only kg-priced materials whose names are safe as Maestro text', () => {
  for (const m of MATERIAL_POOL) assert.match(m, /^[A-Za-z ]+$/)
})

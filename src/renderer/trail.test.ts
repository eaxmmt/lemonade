import assert from 'node:assert/strict'
import { test } from 'node:test'
import { step, visit, type Trail } from './trail.ts'

const walk = (...ids: string[]) => ids.reduce(visit, { ids: [], at: -1 } as Trail)

test('goes back and forward through the shown threads', () => {
  const trail = walk('a', 'b', 'c')
  const back = step(trail, -1)!
  assert.equal(back.ids[back.at], 'b')
  assert.deepEqual(step(back, 1), trail)
  assert.equal(step(trail, 1), null)
  assert.equal(step(walk('a'), -1), null)
  assert.equal(step(walk(), -1), null)
})

test('forgets the threads ahead when going somewhere else', () => {
  assert.deepEqual(visit(step(walk('a', 'b', 'c'), -1)!, 'd'), { ids: ['a', 'b', 'd'], at: 2 })
})

test('showing the same thread again adds nothing', () => {
  assert.deepEqual(walk('a', 'a'), { ids: ['a'], at: 0 })
})

test('keeps only the latest threads', () => {
  const trail = walk(...Array.from({ length: 60 }, (_, i) => String(i)))
  assert.deepEqual([trail.ids.length, trail.ids[0], trail.ids[trail.at]], [50, '10', '59'])
})

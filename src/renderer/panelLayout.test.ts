import assert from 'node:assert/strict'
import { test } from 'node:test'
import { closeTab, moveBelow, moveUp, openTab, parseLayout, type Layout } from './panelLayout.ts'

const all: Layout = { tabs: ['changes', 'vault', 'connections'], active: 'changes', below: null }
const none: Layout = { tabs: [], active: null, below: null }

test('opens a tab once', () => {
  const opened = openTab(none, 'vault')
  assert.deepEqual(opened, { tabs: ['vault'], active: 'vault', below: null })
  assert.deepEqual(openTab(openTab(opened, 'changes'), 'vault'), { tabs: ['vault', 'changes'], active: 'vault', below: null })
})

test('closing the shown tab shows the one next to it', () => {
  assert.equal(closeTab(all, 'changes').active, 'vault')
  assert.equal(closeTab({ ...all, active: 'connections' }, 'connections').active, 'vault')
  assert.equal(closeTab(all, 'vault').active, 'changes')
  assert.deepEqual(closeTab(openTab(none, 'vault'), 'vault'), none)
})

test('splits, trades the lower half, and ends the split', () => {
  const split = moveBelow(all, 'changes')
  assert.deepEqual(split, { tabs: ['vault', 'connections'], active: 'vault', below: 'changes' })
  assert.equal(openTab(split, 'changes'), split)
  assert.deepEqual(moveBelow(split, 'vault'), { tabs: ['connections', 'changes'], active: 'changes', below: 'vault' })
  assert.deepEqual(moveUp(split), { tabs: ['vault', 'connections', 'changes'], active: 'changes', below: null })
  assert.deepEqual(closeTab(split, 'changes'), { ...split, below: null })
})

test('reads a saved layout, and starts over without a usable one', () => {
  const split = moveBelow(all, 'vault')
  assert.deepEqual(parseLayout(JSON.stringify(split)), split)
  assert.deepEqual(parseLayout(JSON.stringify(none)), none)
  for (const bad of [null, '', '{', '3', '{"tabs":1}']) assert.deepEqual(parseLayout(bad), all)
  assert.deepEqual(parseLayout('{"tabs":["old","vault","vault","changes"],"active":"old","below":"changes"}'), { tabs: ['vault'], active: 'vault', below: 'changes' })
})

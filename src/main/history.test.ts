import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Message } from '../shared.ts'
import { describeHistory } from './history.ts'

const say = (role: Message['role'], text: string, images: number[] = []): Message => ({ id: 1, threadId: 'a', role, text, images, threads: [], worked: null, cli: null })

test('history has who said what, and each edited file once', () => {
  assert.equal(describeHistory([], []), null)
  const history = describeHistory([say('user', 'Build a lobby', [1]), say('assistant', 'Done')], [{ file: 'a.lua' }, { file: 'a.lua' }])!
  assert.match(history, /User:\n\[An image you can't see\]\nBuild a lobby\n\nAgent:\nDone\n<\/earlier_conversation>\n\nEdited so far:\n- a\.lua$/)
})

test('history that is too long keeps its newest part', () => {
  const history = describeHistory([say('user', 'oldest'), say('assistant', `start${'x'.repeat(70_000)}`), say('user', 'newest')], [])!
  assert.ok(history.length < 61_000)
  assert.match(history, /\[Left out: 1 older\]/)
  assert.match(history, /User:\nnewest/)
  assert.doesNotMatch(history, /oldest|startx/)
})

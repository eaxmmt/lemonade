import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attachThread, changeUnsent, subscribeUnsent, unsentIn } from './unsent.ts'

test('each thread keeps its own, and whoever shows it hears of changes', () => {
  let heard = 0
  const stop = subscribeUnsent(() => heard++)
  changeUnsent('a', { text: 'Hi' })
  changeUnsent('a', { sending: true })
  assert.deepEqual(unsentIn('a'), { text: 'Hi', images: [], threads: [], sending: true })
  assert.deepEqual(unsentIn('b'), { text: '', images: [], threads: [], sending: false })
  // React shows it again whenever this gives something new.
  assert.equal(unsentIn('b'), unsentIn('b'))
  stop()
  changeUnsent('a', { text: '', sending: false })
  assert.equal(heard, 2)
})

test('a thread is attached once, never to itself, and not while sending', () => {
  attachThread('c', 'other')
  attachThread('c', 'other')
  attachThread('c', 'c')
  changeUnsent('c', { sending: true })
  attachThread('c', 'late')
  assert.deepEqual(unsentIn('c').threads, ['other'])
})

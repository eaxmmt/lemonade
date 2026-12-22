import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changeUnsent, subscribeUnsent, unsentIn } from './unsent.ts'

test('each thread keeps its own, and whoever shows it hears of changes', () => {
  let heard = 0
  const stop = subscribeUnsent(() => heard++)
  changeUnsent('a', { text: 'Hi' })
  changeUnsent('a', { sending: true })
  assert.deepEqual(unsentIn('a'), { text: 'Hi', images: [], sending: true })
  assert.deepEqual(unsentIn('b'), { text: '', images: [], sending: false })
  // React shows it again whenever this gives something new.
  assert.equal(unsentIn('b'), unsentIn('b'))
  stop()
  changeUnsent('a', { text: '', sending: false })
  assert.equal(heard, 2)
})

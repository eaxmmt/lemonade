import assert from 'node:assert/strict'
import { test } from 'node:test'
import { duration } from './duration.ts'

test('a duration shows its two largest units', () => {
  const shown = [200, 3400, 59_600, 125_000, 3_840_000].map(duration)
  assert.deepEqual(shown, ['1s', '3s', '1m 0s', '2m 5s', '1h 4m'])
})

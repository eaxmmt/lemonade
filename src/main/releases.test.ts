import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isNewer } from './releases.ts'

test('versions are compared by number, part by part', () => {
  assert.equal(isNewer('2.1.354', '2.1.99'), true)
  assert.equal(isNewer('2.1.99', '2.1.354'), false)
  assert.equal(isNewer('2.0.0', '1.9.9'), true)
  assert.equal(isNewer('1.9.9', '2.0.0'), false)
  assert.equal(isNewer('1.6.1', '1.6.1'), false)
})

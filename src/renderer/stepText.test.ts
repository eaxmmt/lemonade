import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Step, StepKind } from '../shared.ts'
import { sumUp } from './stepText.ts'

const step = (kind: StepKind, subject = ''): Step => ({ id: 1, messageId: 1, kind, subject, state: 'done' })

test('steps add up to a few words, counting a file once', () => {
  assert.equal(sumUp([step('thinking'), step('edit', 'a'), step('command', 'x'), step('edit', 'a'), step('edit', 'b'), step('command', 'x')]), 'Edited 2 files, ran 2 commands')
  assert.equal(sumUp([step('read', 'a')]), 'Read a file')
  assert.equal(sumUp([step('edit', 'a, b, c')]), 'Edited 3 files')
  assert.equal(sumUp([step('thinking')]), 'Thought about it')
})

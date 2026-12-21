import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseFields, readGeneration, readStep, toModel } from './antigravity.ts'

const field = (tag: number[], value: number[]) => [...tag, value.length, ...value]
const letters = (text: string) => [...Buffer.from(text)]

test('reads which model a step used, and how much', () => {
  const usage = [8, 9, 16, 100, 40, 0xac, 0x02, 24, 7, ...field([90], letters('request'))]
  const step = [...field([10], [8, 60]), ...field([74], usage)]
  assert.deepEqual(readStep(Uint8Array.from(step)), [
    { id: 'request', at: 60_000, modelId: 9, tokens: { input: 100, cacheRead: 300, cacheWrite: 0, output: 7 } },
  ])
  const generation = field([10], [24, 9, ...field([0x9a, 1], letters('gemini-4-neon-control'))])
  assert.deepEqual(readGeneration(Uint8Array.from(generation)), { id: 9, name: 'gemini-4-neon-control' })
})

test('ignores what is cut off', () => {
  assert.equal(parseFields(Uint8Array.of(0x12, 0x7f, 0)), null)
  assert.deepEqual(readStep(Uint8Array.of(0x12, 0x7f, 0)), [])
})

test("a model's effort is not part of its name", () => {
  assert.equal(toModel('gemini-4-hydrogen-tiered-high'), 'gemini-4-hydrogen')
  assert.equal(toModel('Gemini 4 Neon (XHigh)'), 'gemini-4-neon')
  assert.equal(toModel('claude-opus-5-5-medium'), 'claude-opus-5-5')
})

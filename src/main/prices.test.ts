import assert from 'node:assert/strict'
import { test } from 'node:test'
import { price } from './prices.ts'

const none = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 }
const about = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} isn't ${expected}`)

test("costs match what Claude Code says they are", () => {
  // From a real session: Claude Code said $0.00812937. It was several requests, each short enough for the lower price.
  const requests = [
    { tokens: { ...none, input: 1246, output: 680 }, hourLong: 0 },
    { tokens: { ...none, cacheRead: 68657 }, hourLong: 0 },
    { tokens: { ...none, cacheWrite: 34891 }, hourLong: 34891 },
  ]
  const costs = requests.map((request) => price({ model: 'claude-haiku-5-5', fast: false, ...request })!.cost)
  about(costs.flatMap(Object.values<number>).reduce((a, b) => a + b), 0.00812937)
})

test('long and fast requests cost more, and reading from the cache saves', () => {
  const input = (tokens: number, fast: boolean) =>
    price({ model: 'gpt-6.2-sol', tokens: { ...none, input: tokens }, hourLong: 0, fast })!.cost.input
  about(input(100_000, false), 0.2)
  about(input(100_000, true), 0.4)
  about(input(300_000, false), 1.2)
  about(input(300_000, true), 2.4)
  about(price({ model: 'claude-opus-5-5', tokens: { ...none, cacheRead: 1000 }, hourLong: 0, fast: false })!.saved, 0.0038)
})

test('an unknown model has no price', () => {
  assert.equal(price({ model: 'mystery-1', tokens: none, hourLong: 0, fast: false }), null)
})

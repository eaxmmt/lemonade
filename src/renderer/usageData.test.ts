import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inRange, lastDays, scale, showShare, showTime, showTokens } from './usageData.ts'

test('the last days end today, each at midnight', () => {
  const days = lastDays(new Date(2026, 11, 21, 15))
  assert.equal(days.length, 90)
  assert.deepEqual(days.at(-1), new Date(2026, 11, 21))
  assert.deepEqual(days.at(-30), new Date(2026, 10, 22))
})

test('a range keeps its newest days', () => {
  const sessions = [82, 83, 89].map((day) => ({ agent: 'codex' as const, day }))
  assert.deepEqual(inRange({ rows: [], sessions }, 7).sessions.map(({ day }) => day), [83, 89])
})

test('amounts are short', () => {
  assert.equal(showTokens(392_123_456), '392M')
  assert.equal(showShare(1, 5000), '<0.1%')
  assert.equal(showShare(0, 0), '0.0%')
  assert.equal(showTime((5 * 24 + 8) * 60 * 60_000), '5d 8h')
  assert.equal(showTime(128 * 60_000), '2h 8m')
  assert.equal(showTime(-1), '0m')
})

test("a chart's lines are round and reach its highest point", () => {
  assert.deepEqual(scale(140), { top: 150, ticks: [0, 50, 100, 150] })
  assert.deepEqual(scale(0), { top: 1, ticks: [0] })
})

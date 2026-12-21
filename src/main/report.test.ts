import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarize } from './report.ts'

const request = (at: number, key: string, session: string, output: number, model = 'claude-opus-5-5') => ({
  agent: 'claude' as const,
  at,
  key,
  session,
  model,
  tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output },
  hourLong: 0,
  fast: false,
})

test('counts each request once, on the day it started', () => {
  const { rows, sessions } = summarize(
    [request(5, 'a', 's1', 99), request(11, 'b', 's1', 10), request(10, 'b', 's1', 40), request(25, 'c', 's2', 5)],
    [10, 20],
  )
  assert.deepEqual(rows.map(({ day, tokens }) => [day, tokens.output]), [[0, 40], [1, 5]])
  assert.deepEqual(sessions, [{ agent: 'claude', day: 0 }, { agent: 'claude', day: 1 }])
})

test('tokens of a model without prices still count', () => {
  const { rows } = summarize([request(10, 'a', 's', 7, 'mystery-1')], [10])
  assert.equal(rows[0]!.priced, false)
  assert.equal(rows[0]!.tokens.output, 7)
  assert.equal(rows[0]!.cost.output, 0)
})

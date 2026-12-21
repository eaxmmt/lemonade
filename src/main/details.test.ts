import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readAntigravityDetails, readClaudeDetails, readCodexDetails } from './details.ts'

const resets = '2026-12-21T05:10:00+00:00'

test('reads what is left of a Codex plan', () => {
  const details = readCodexDetails(
    { account: { email: 'dev@example.com', planType: 'plus' } },
    {
      rateLimits: { primary: { usedPercent: 9, windowDurationMins: 300, resetsAt: 100 }, secondary: null },
      rateLimitResetCredits: { availableCount: 1 },
    },
    { data: [{ displayName: 'A', hidden: false }, { displayName: 'B', hidden: true }] },
  )
  assert.deepEqual(details, {
    account: 'dev@example.com',
    plan: 'ChatGPT Plus',
    limits: [{ name: 'Session', percent: 9, resetsAt: 100_000, hours: 5 }],
    resets: 1,
    models: ['A'],
  })
  assert.deepEqual(readCodexDetails(undefined, undefined, undefined).limits, [])
})

test('reads what is left of a Claude plan', () => {
  const weekly = { utilization: 10, resets_at: null }
  const { limits, models } = readClaudeDetails(
    { rate_limits: { five_hour: { utilization: 75, resets_at: resets }, seven_day: weekly, model_scoped: [{ display_name: 'Fable', ...weekly }] } },
    [{ value: 'default', displayName: 'Default' }, { value: 'opus', displayName: 'Opus 5.5' }],
  )
  assert.deepEqual(limits, [
    { name: 'Session', percent: 75, resetsAt: Date.parse(resets), hours: 5 },
    { name: 'Weekly', percent: 10, resetsAt: null, hours: 168 },
    { name: 'Fable · Weekly', percent: 10, resetsAt: null, hours: 168 },
  ])
  assert.deepEqual(models, ['Opus 5.5'])
  assert.deepEqual(readClaudeDetails({ rate_limits: null }, []).limits, [])
})

test('reads what is left of an Antigravity plan', () => {
  const buckets = [{ window: 'weekly', remaining_fraction: 0.25, reset_time: resets }, { window: '5h', remaining_fraction: 1 }]
  const { limits, models } = readAntigravityDetails(
    { command: { data: { groups: [{ name: 'Gemini Models', buckets }] } } },
    'Fetching models...\na-high\tGemini 4 Neon (High)\r\na-low\tGemini 4 Neon (Low)\n',
  )
  assert.deepEqual(limits, [
    { name: 'Gemini Models · Session', percent: 0, resetsAt: null, hours: 5 },
    { name: 'Gemini Models · Weekly', percent: 75, resetsAt: Date.parse(resets), hours: 168 },
  ])
  assert.deepEqual(models, ['Gemini 4 Neon'])
})

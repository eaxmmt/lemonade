import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readLimits } from './usage.ts'

test('reads the plan limits that apply, and says when none do', () => {
  const resets_at = '2026-12-21T05:10:00+00:00'
  const five_hour = { utilization: 75, resets_at }
  const weekly = { utilization: 10, resets_at: null }
  assert.deepEqual(readLimits({ rate_limits: { five_hour, seven_day: weekly, seven_day_opus: null } }), [
    { name: '5-hour limit', percent: 75, resetsAt: Date.parse(resets_at) },
    { name: 'Weekly limit', percent: 10, resetsAt: null },
  ])
  const model_scoped = [{ display_name: 'Opus', ...weekly }]
  assert.deepEqual(readLimits({ rate_limits: { model_scoped, seven_day_opus: weekly } })?.map(({ name }) => name), [
    'Weekly Opus limit',
  ])
  assert.equal(readLimits({ rate_limits: null }), null)
})

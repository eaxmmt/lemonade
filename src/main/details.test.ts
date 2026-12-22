import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { createRedeemer, readAntigravityDetails, readClaudeDetails, readCodexDetails, shareAntigravityLogin } from './details.ts'

const resets = '2026-12-21T05:10:00+00:00'

test('reads what is left of a Codex plan', () => {
  const details = readCodexDetails(
    { account: { email: 'dev@example.com', planType: 'plus' } },
    {
      rateLimits: { primary: { usedPercent: 9, windowDurationMins: 300, resetsAt: 100 }, secondary: null },
      rateLimitResetCredits: {
        availableCount: 2,
        credits: [
          { status: 'redeemed', expiresAt: 100 },
          { status: 'available', expiresAt: 300 },
          { status: 'available', expiresAt: 200 },
          { status: 'available', expiresAt: null },
        ],
      },
    },
    {
      data: [
        { model: 'gpt-6.2-sol', displayName: 'GPT-6.2-Sol', hidden: false },
        { model: 'gpt-6-sol', displayName: 'GPT-6-Sol', hidden: false },
        { model: 'gpt-6-luna', displayName: 'GPT-6 Luna', hidden: false },
        { model: 'gpt-5.6-terra', displayName: 'GPT-5.6-Terra', hidden: false },
        { model: 'gpt-reserve', displayName: 'GPT-Reserve', hidden: true },
      ],
    },
  )
  assert.deepEqual(details, {
    account: 'dev@example.com',
    plan: 'ChatGPT Plus',
    limits: [{ name: 'Session', percent: 9, resetsAt: 100_000, hours: 5 }],
    resets: { count: 2, expiresAt: 200_000 },
    models: [
      { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', older: false },
      { id: 'gpt-6-sol', name: 'GPT-6 Sol', older: true },
      { id: 'gpt-6-luna', name: 'GPT-6 Luna', older: false },
      { id: 'gpt-5.6-terra', name: 'GPT-5.6 Terra', older: true },
    ],
  })
  const nothing = readCodexDetails(undefined, undefined, undefined)
  assert.deepEqual([nothing.limits, nothing.resets], [[], null])
  const counted = readCodexDetails(undefined, { rateLimitResetCredits: { availableCount: 1, credits: null } }, undefined)
  assert.deepEqual(counted.resets, { count: 1, expiresAt: null })
})

test('trying a reset again only uses a second one once the first is settled', async () => {
  const keys: string[] = []
  let offline = true
  const redeem = createRedeemer(async (key) => {
    keys.push(key)
    if (offline) throw new Error('Offline')
    return 'reset'
  })
  await assert.rejects(redeem(), /Offline/)
  offline = false
  assert.deepEqual(await Promise.all([redeem(), redeem()]), ['reset', 'reset'])
  await redeem()
  assert.equal(keys.length, 3)
  assert.equal(keys[0], keys[1])
  assert.notEqual(keys[1], keys[2])
})

test('reads what is left of a Claude plan', () => {
  const weekly = { utilization: 10, resets_at: null }
  const { limits, models } = readClaudeDetails(
    { rate_limits: { five_hour: { utilization: 75, resets_at: resets }, seven_day: weekly, model_scoped: [{ display_name: 'Fable', ...weekly }] } },
    [
      { value: 'default', displayName: 'Default', resolvedModel: 'claude-opus-5-6' },
      { value: 'opus', displayName: 'Opus 5.6', resolvedModel: 'claude-opus-5-6' },
      { value: 'claude-opus-5-5', displayName: 'Opus 5.5', overflow: true },
    ],
  )
  assert.deepEqual(limits, [
    { name: 'Session', percent: 75, resetsAt: Date.parse(resets), hours: 5 },
    { name: 'Weekly', percent: 10, resetsAt: null, hours: 168 },
    { name: 'Fable · Weekly', percent: 10, resetsAt: null, hours: 168 },
  ])
  assert.deepEqual(models, [
    { id: 'claude-opus-5-6', name: 'Opus 5.6', older: false },
    { id: 'claude-opus-5-5', name: 'Opus 5.5', older: true },
  ])
  assert.deepEqual(readClaudeDetails({ rate_limits: null }, []).limits, [])
})

test('reads what is left of an Antigravity plan', () => {
  const buckets = [{ window: 'weekly', remaining_fraction: 0.25, reset_time: resets }, { window: '5h', remaining_fraction: 1 }]
  const { limits, models } = readAntigravityDetails(
    { command: { data: { groups: [{ name: 'Gemini Models', buckets }] } } },
    [
      'Fetching models...',
      'gemini-4-neon-high\tGemini Neon (High)\r',
      'gemini-4-neon-xhigh\tGemini Neon (XHigh)',
      'gemini-5-flash-low\tGemini 5 Flash (Low)',
      'gemini-3.8-flash-high\tGemini 3.8 Flash (High)',
      'gemini-pro-orchestrator-neon\tOrchestrator (Neon)',
      'gemini-pro-orchestrator\tOrchestrator (Carbon)',
      'claude-opus-5-5-high\tClaude Opus 5.5 (High)',
      '',
    ].join('\n'),
  )
  assert.deepEqual(limits, [
    { name: 'Gemini Models · Session', percent: 0, resetsAt: null, hours: 5 },
    { name: 'Gemini Models · Weekly', percent: 75, resetsAt: Date.parse(resets), hours: 168 },
  ])
  // Names leave out what IDs have, so a thread can only be started with the ID it gave.
  assert.deepEqual(models.map(({ id, name, older }) => [id, name, older]), [
    ['gemini-4-neon', 'Gemini Neon', false],
    ['gemini-5-flash', 'Gemini 5 Flash', false],
    ['gemini-3.8-flash', 'Gemini 3.8 Flash', true],
    ['gemini-pro-orchestrator-neon', 'Orchestrator (Neon)', false],
    ['gemini-pro-orchestrator', 'Orchestrator (Carbon)', false],
    ['claude-opus-5-5', 'Claude Opus 5.5', false],
  ])
})

test("Antigravity's own home follows whether the user is signed in", () => {
  const root = mkdtempSync(path.join(tmpdir(), 'lemonade-test-'))
  const user = path.join(root, 'user')
  const own = path.join(root, 'own')
  const marker = (home: string) => path.join(home, '.gemini', 'antigravity-unified-session')
  try {
    mkdirSync(path.dirname(marker(user)), { recursive: true })
    writeFileSync(marker(user), '')
    shareAntigravityLogin(own, user)
    assert.ok(existsSync(marker(own)))
    rmSync(marker(user))
    shareAntigravityLogin(own, user)
    assert.ok(!existsSync(marker(own)))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

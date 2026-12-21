import type { SDKControlGetUsageResponse } from '@anthropic-ai/claude-agent-sdk'
import { homedir } from 'node:os'
import type { Limit } from '../shared.ts'
import { findAgent } from './agents.ts'

/** Asks Claude Code how much of the plan is used, without sending a message. Null if no plan limits apply. */
export async function getLimits(): Promise<Limit[] | null> {
  const claude = findAgent('claude')
  if (!claude) return null
  // Loaded only once it's needed, because it takes about 20 MB.
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  const stop = AbortSignal.timeout(20_000)
  const abortController = new AbortController()
  const ended = new Promise<void>((resolve) => abortController.signal.addEventListener('abort', () => resolve()))
  stop.addEventListener('abort', () => abortController.abort())
  // Claude Code stays open for as long as a message could still come.
  async function* noMessages() {
    await ended
  }
  try {
    const claudeCode = query({
      prompt: noMessages(),
      // No settings, so none of the user's hooks run.
      options: { pathToClaudeCodeExecutable: claude, cwd: homedir(), abortController, persistSession: false, settingSources: [] },
    })
    return readLimits(await claudeCode.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET())
  } finally {
    abortController.abort()
  }
}

export function readLimits({ rate_limits: limits }: Pick<SDKControlGetUsageResponse, 'rate_limits'>): Limit[] | null {
  if (!limits) return null
  const windows: { name: string; window: { utilization: number | null; resets_at: string | null } | null | undefined; hours?: number }[] = [
    { name: 'Session', window: limits.five_hour, hours: 5 },
    { name: 'Weekly', window: limits.seven_day },
    ...(limits.model_scoped?.map((window) => ({ name: `Weekly ${window.display_name}`, window })) ?? [
      { name: 'Weekly Opus', window: limits.seven_day_opus },
      { name: 'Weekly Sonnet', window: limits.seven_day_sonnet },
    ]),
  ]
  return windows.flatMap(({ name, window, hours = 7 * 24 }) =>
    typeof window?.utilization === 'number'
      ? [{ name, percent: window.utilization, resetsAt: window.resets_at ? Date.parse(window.resets_at) : null, hours }]
      : [],
  )
}

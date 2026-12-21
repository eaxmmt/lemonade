import type { ModelInfo, SDKControlGetUsageResponse } from '@anthropic-ai/claude-agent-sdk'
import { mkdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import type { Agent, AgentDetails, Limit } from '../shared.ts'
import { AGENT_NAMES, findAgent, startAgent } from './agents.ts'
import { finish, stop } from './processes.ts'

const ANSWER_TIME = 20_000
const SESSION = 5
const WEEK = 7 * 24

/** Asks a signed-in agent about its plan, without sending a message. */
export function getAgentDetails(agent: Agent): Promise<AgentDetails> {
  return { codex: askCodex, claude: askClaude, antigravity: askAntigravity }[agent]()
}

const notInstalled = (agent: Agent) => new Error(`${AGENT_NAMES[agent]} isn't installed.`)
const time = (date: string | null | undefined) => (date ? Date.parse(date) : null)

function nameWindow(hours: number): string {
  if (hours === SESSION) return 'Session'
  if (hours === WEEK) return 'Weekly'
  return hours % 24 === 0 ? `${hours / 24}-day` : `${Math.round(hours)}-hour`
}

async function askCodex(): Promise<AgentDetails> {
  const codex = startAgent('codex', ['app-server'], { cwd: tmpdir() })
  if (!codex) throw notInstalled('codex')
  const questions = ['account/read', 'account/rateLimits/read', 'model/list']
  let timer: NodeJS.Timeout | undefined
  try {
    const answers = await new Promise<unknown[]>((resolve, reject) => {
      const answers: unknown[] = []
      let missing = questions.length
      timer = setTimeout(() => reject(new Error('Codex took too long to answer.')), ANSWER_TIME)
      codex.on('error', reject)
      codex.on('close', () => reject(new Error('Codex stopped before answering.')))
      codex.stdin!.on('error', reject)
      // Left alone, a full pipe would stop it.
      codex.stderr!.resume()
      createInterface(codex.stdout!).on('line', (line) => {
        const { id, method, result } = parse(line)
        if (method !== undefined || typeof id !== 'number' || id === 0) return
        // A question it can't answer shouldn't hide the others.
        answers[id - 1] = result
        if (--missing === 0) resolve(answers)
      })
      const clientInfo = { name: 'lemonade', title: 'Lemonade', version: '0.1.0' }
      const messages = [
        { id: 0, method: 'initialize', params: { clientInfo } },
        { method: 'initialized' },
        ...questions.map((method, index) => ({ id: index + 1, method, params: {} })),
      ]
      codex.stdin!.write(messages.map((message) => `${JSON.stringify(message)}\n`).join(''))
    })
    return readCodexDetails(answers[0], answers[1], answers[2])
  } finally {
    clearTimeout(timer)
    stop(codex)
  }
}

function parse(line: string): any {
  try {
    return JSON.parse(line) ?? {}
  } catch {
    return {}
  }
}

export function readCodexDetails(account: any, usage: any, models: any): AgentDetails {
  const windows = [usage?.rateLimits?.primary, usage?.rateLimits?.secondary]
  const plan: string | undefined = account?.account?.planType
  return {
    account: account?.account?.email ?? null,
    plan: plan ? `ChatGPT ${plan[0]!.toUpperCase()}${plan.slice(1)}` : null,
    limits: windows.flatMap((window): Limit[] => {
      if (typeof window?.usedPercent !== 'number' || !window.windowDurationMins) return []
      const hours = window.windowDurationMins / 60
      return [{ name: nameWindow(hours), percent: window.usedPercent, resetsAt: window.resetsAt ? window.resetsAt * 1000 : null, hours }]
    }),
    resets: usage?.rateLimitResetCredits?.availableCount ?? 0,
    models: (models?.data ?? []).filter((model: any) => !model.hidden).map((model: any) => model.displayName),
  }
}

async function askClaude(): Promise<AgentDetails> {
  const claude = findAgent('claude')
  if (!claude) throw notInstalled('claude')
  // Loaded only once it's needed, because it takes about 20 MB.
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  const late = AbortSignal.timeout(ANSWER_TIME)
  const abortController = new AbortController()
  const ended = new Promise<void>((resolve) => abortController.signal.addEventListener('abort', () => resolve()))
  late.addEventListener('abort', () => abortController.abort())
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
    const [usage, models] = await Promise.all([
      claudeCode.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }),
      claudeCode.supportedModels(),
    ])
    return readClaudeDetails(usage, models)
  } finally {
    abortController.abort()
  }
}

/** `claude auth status` already says whose account it is. */
export function readClaudeDetails(
  { rate_limits: limits }: Pick<SDKControlGetUsageResponse, 'rate_limits'>,
  models: Pick<ModelInfo, 'value' | 'displayName'>[],
): AgentDetails {
  type Window = { utilization: number | null; resets_at: string | null } | null | undefined
  const windows: { name: string; window: Window; hours: number }[] = [
    { name: nameWindow(SESSION), window: limits?.five_hour, hours: SESSION },
    { name: nameWindow(WEEK), window: limits?.seven_day, hours: WEEK },
    ...(limits?.model_scoped ?? []).map((window) => ({ name: `${window.display_name} · Weekly`, window, hours: WEEK })),
  ]
  return {
    account: null,
    plan: null,
    limits: windows.flatMap(({ name, window, hours }) =>
      typeof window?.utilization === 'number' ? [{ name, percent: window.utilization, resetsAt: time(window.resets_at), hours }] : [],
    ),
    resets: 0,
    models: models.filter(({ value }) => value !== 'default').map(({ displayName }) => displayName),
  }
}

async function askAntigravity(): Promise<AgentDetails> {
  // In a home of its own, because it would start the MCP servers set up in the user's. The login isn't kept in there.
  const home = path.join(tmpdir(), 'lemonade-antigravity')
  mkdirSync(home, { recursive: true })
  const env = { ...process.env, USERPROFILE: home, HOME: home, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }
  async function ask(...args: string[]): Promise<string> {
    const agy = startAgent('antigravity', args, { cwd: home, env })
    if (!agy) throw notInstalled('antigravity')
    const { code, output, errors, late } = await finish(agy, ANSWER_TIME)
    if (late) throw new Error('Antigravity took too long to answer.')
    if (code !== 0) throw new Error(errors || "Antigravity didn't answer.")
    return output
  }
  const [usage, models] = await Promise.all([ask('usage', '--json'), ask('models').catch(() => '')])
  return readAntigravityDetails(JSON.parse(usage), models)
}

export function readAntigravityDetails(usage: any, models: string): AgentDetails {
  const limits: Limit[] = (usage?.command?.data?.groups ?? []).flatMap((group: any) =>
    (group.buckets ?? []).flatMap((bucket: any): Limit[] => {
      const hours = { '5h': SESSION, weekly: WEEK }[bucket.window as string]
      if (!hours || typeof bucket.remaining_fraction !== 'number') return []
      const percent = 100 - bucket.remaining_fraction * 100
      return [{ name: `${group.name} · ${nameWindow(hours)}`, percent, resetsAt: time(bucket.reset_time), hours }]
    }),
  )
  // Each line is an ID and a name such as "Gemini 4 Neon (High)", once for each effort.
  const names = models.split(/\r?\n/).flatMap((line) => line.split('\t')[1]?.split(' (')[0]?.trim() || [])
  return {
    account: null,
    plan: null,
    limits: limits.toSorted((a, b) => a.hours - b.hours),
    resets: 0,
    models: [...new Set(names)],
  }
}

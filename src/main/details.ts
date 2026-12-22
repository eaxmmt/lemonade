import type { ModelInfo, SDKControlGetUsageResponse } from '@anthropic-ai/claude-agent-sdk'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import type { Agent, AgentDetails, AgentModel, Limit, ResetOutcome, SavedResets } from '../shared.ts'
import { AGENT_NAMES, findAgent, startAgent } from './agents.ts'
import { toModel } from './antigravity.ts'
import { openCodex, type CodexServer } from './codexServer.ts'
import { finish } from './processes.ts'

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

/**
 * Codex and Antigravity don't say which models are older. Those are the ones with a newer version of the same
 * model, such as "GPT-6 Sol" next to "GPT-6.2 Sol", or that are a whole version behind the maker's newest. A name
 * without a version says nothing.
 */
function markOlder(models: Omit<AgentModel, 'older'>[]): AgentModel[] {
  const read = (name: string) => {
    const [, major, minor] = /(\d+)(?:\.(\d+))?/.exec(name) ?? []
    return { maker: name.split(/[ -]/)[0], kind: name.replace(/\d+(\.\d+)?/, ''), major: Number(major ?? 0), minor: Number(minor ?? 0) }
  }
  const versions = models.map(({ name }) => read(name))
  return models.map((model, index) => {
    const own = versions[index]!
    const older = versions.some(
      (other) => own.major > 0 && other.maker === own.maker && (other.major > own.major || (other.kind === own.kind && other.major === own.major && other.minor > own.minor)),
    )
    return { ...model, older }
  })
}

async function withCodex<T>(use: (codex: CodexServer) => Promise<T>): Promise<T> {
  const codex = openCodex({ cwd: tmpdir() })
  const late = setTimeout(() => codex.stop(new Error('Codex took too long to answer.')), ANSWER_TIME)
  try {
    return await use(codex)
  } finally {
    clearTimeout(late)
    codex.close()
  }
}

function askCodex(): Promise<AgentDetails> {
  return withCodex(async (codex) => {
    // A question it can't answer shouldn't hide the others.
    const ask = (method: string) => Promise.race([codex.failed, codex.request(method).catch(() => undefined)])
    const [account, usage, models] = await Promise.all(['account/read', 'account/rateLimits/read', 'model/list'].map(ask))
    return readCodexDetails(account, usage, models)
  })
}

/**
 * An attempt keeps its key until its outcome is known, so trying again after an error can't use up a second reset.
 * Neither can asking again while one is underway.
 */
export function createRedeemer(redeem: (key: string) => Promise<ResetOutcome>): () => Promise<ResetOutcome> {
  let key: string | undefined
  let pending: Promise<ResetOutcome> | undefined
  async function attempt(): Promise<ResetOutcome> {
    const outcome = await redeem((key ??= randomUUID()))
    key = undefined
    return outcome
  }
  return () => (pending ??= attempt().finally(() => (pending = undefined)))
}

export const redeemReset = createRedeemer((idempotencyKey) =>
  withCodex(async (codex) => (await codex.request('account/rateLimitResetCredit/consume', { idempotencyKey })).outcome),
)

function readResets(saved: any): SavedResets | null {
  if (typeof saved?.availableCount !== 'number') return null
  const expiries = (saved.credits ?? []).flatMap(({ status, expiresAt }: any) => (status === 'available' && expiresAt ? [expiresAt * 1000] : []))
  return { count: saved.availableCount, expiresAt: expiries.length > 0 ? Math.min(...expiries) : null }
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
    resets: readResets(usage?.rateLimitResetCredits),
    models: markOlder(
      (models?.data ?? [])
        .filter((model: any) => !model.hidden)
        // Only some have a dash before the last part, as in "GPT-6.2-Sol".
        .map((model: any) => ({ id: model.model, name: model.displayName.replace(/^(GPT-[\d.]+)-/, '$1 ') })),
    ),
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
  models: (Pick<ModelInfo, 'value' | 'displayName' | 'resolvedModel'> & { overflow?: boolean })[],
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
    resets: null,
    models: models
      .filter(({ value }) => value !== 'default')
      // The newest go by names such as "opus", which would mean another model later on.
      .map(({ value, resolvedModel, displayName, overflow }) => ({ id: resolvedModel ?? value, name: displayName, older: overflow ?? false })),
  }
}

/**
 * The login is in Windows' credentials, but Antigravity only looks there if this empty file is in its home.
 * Without it, it says it's signed out.
 */
export function shareAntigravityLogin(home: string, userHome = homedir()): void {
  const marker = (folder: string) => path.join(folder, '.gemini', 'antigravity-unified-session')
  mkdirSync(path.dirname(marker(home)), { recursive: true })
  if (existsSync(marker(userHome))) writeFileSync(marker(home), '')
  else rmSync(marker(home), { force: true })
}

async function askAntigravity(): Promise<AgentDetails> {
  // In a home of its own, because it would start the MCP servers set up in the user's.
  const home = path.join(tmpdir(), 'lemonade-antigravity')
  shareAntigravityLogin(home)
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
  // Each line is an ID and a name, such as "gemini-4-neon-high" and "Gemini Neon (High)", once for each effort.
  const names = new Map<string, string>()
  for (const line of models.split(/\r?\n/)) {
    const [id, name] = line.split('\t')
    if (id && name && !names.has(toModel(id))) names.set(toModel(id), name.trim().replace(/ \((low|medium|high|xhigh|max)\)$/i, ''))
  }
  return {
    account: null,
    plan: null,
    limits: limits.toSorted((a, b) => a.hours - b.hours),
    resets: null,
    models: markOlder([...names].map(([id, name]) => ({ id, name }))),
  }
}

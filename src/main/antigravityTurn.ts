import type { ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Effort } from '../shared.ts'
import { ANTIGRAVITY_HOME, startAgent } from './agents.ts'
import { blenderTools } from './blender.ts'
import { readChange, readTexts } from './changes.ts'
import { checkTool, describe, LINKS, LostSession, nameTool, type AppTools, type Turn } from './claude.ts'
import { delegateTools } from './delegate.ts'
import { openGate } from './gate.ts'
import { readGlobalInstructions } from './instructions.ts'
import { foldersUpToCheckout, isInside, isPlainFile } from './paths.ts'
import { price } from './prices.ts'
import { isReadingScript } from './reading.ts'
import { refusal, robloxTools } from './roblox.ts'
import { openRpc } from './rpc.ts'
import { describeCall, describeThought, readOutput, shortPath, type StepReport } from './steps.ts'

const STOP_TIME = 5000

/** Without this, Antigravity edits a project's files without asking. */
const SETTINGS = { toolPermission: 'strict' }

const QUESTIONS = 'If you need to ask the user something, ask it in your reply, because the ask_question tool does not work here.'

/** They only plan or start subagents, whose own actions ask too. */
const HARMLESS = ['update_steps', 'define_subagent', 'invoke_subagent', 'manage_subagents', 'send_message']

const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']

interface Options {
  cwd: string
  home: string
  onNotice: (method: string, params: any) => void
  onRequest: (method: string, params: any, signal: AbortSignal) => Promise<object>
}

const start = (cwd: string, home: string): ChildProcess | null =>
  startAgent('antigravity', ['acp', '--gemini-dir', home], { cwd, env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } })

/** Starts Antigravity's server for the Agent Client Protocol. Close it when done. */
export function openAntigravity({ cwd, home, ...options }: Options, run = start) {
  const file = path.join(home, 'antigravity-cli', 'settings.json')
  const settings = JSON.stringify(SETTINGS)
  mkdirSync(path.dirname(file), { recursive: true })
  // Writing empties it for a moment, when another thread's could be reading it.
  if (!existsSync(file) || readFileSync(file, 'utf8') !== settings) writeFileSync(file, settings)
  const child = run(cwd, home)
  if (!child) throw new Error("Antigravity isn't installed.")
  const rpc = openRpc(child, { name: 'Antigravity', ...options })
  const ready = rpc.request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'lemonade', title: 'Lemonade', version: '0.1.0' } })
  ready.catch(() => {})
  return {
    ...rpc,
    async request(method: string, params?: object): Promise<any> {
      await ready
      return rpc.request(method, params)
    },
  }
}

/** Resolves when Antigravity is done, and rejects if the turn failed. */
export async function runAntigravityTurn(turn: Turn, open: (options: Options) => ReturnType<typeof openAntigravity> = openAntigravity, home = ANTIGRAVITY_HOME): Promise<void> {
  if (!(await mayStart(turn))) {
    if (turn.stop.aborted) return
    throw new Error("Antigravity can't leave out this project's own hooks and servers, so the thread didn't start.")
  }
  const apps = [robloxTools(turn.getPlace()), blenderTools(turn.getBlender, turn.folder), delegateTools(turn.delegate)].filter((tools) => tools !== null)
  /** Why calls that Antigravity asked about won't go through, by tool. The gate tells it, because an answer can't. */
  const refused = new Map<string, string>()
  const gate = await openGate({
    servers: Object.assign({}, ...apps.map(({ servers }) => servers)),
    check(server, name, input) {
      const tool = toolName(server, name)
      const reason = refused.get(tool) ?? checkTool(turn, tool, input)
      refused.delete(tool)
      return reason
    },
    onResult: (server, name, input, result) => reportCall(turn, toolName(server, name), input, result),
  })
  const usage = countUsage(turn)
  const reply = readReply(turn)
  const thought = readThoughts(turn)
  const edited = new Set<string>()
  let sessionId = ''
  const answer = answerPermissions(turn, apps, refused, () => path.join(home, 'antigravity-cli', 'brain', sessionId))

  function onNotice(method: string, params: any): void {
    if (method !== 'session/update' || !sessionId || params?.sessionId !== sessionId) return
    const { update } = params
    if (update.sessionUpdate === 'agent_thought_chunk') return thought.add(update.content?.text)
    if (['agent_message_chunk', 'tool_call'].includes(update.sessionUpdate)) thought.finish()
    if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') reply.add(update.messageId, update.content.text)
    else if (update.sessionUpdate === 'usage_update') usage.add(update)
    else if (update.sessionUpdate === 'session_info_update' && update.title) turn.onTitle(update.title)
    else if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
      reply.finish()
      turn.onStep(update.toolCallId, describeUpdate(update, turn.folder))
      if (update.status !== 'completed' || edited.has(update.toolCallId)) return
      edited.add(update.toolCallId)
      for (const change of readEdits(update, home)) if (change.lines.length > 0) turn.onChange(change)
    }
  }

  let deadline: NodeJS.Timeout | undefined
  let antigravity: ReturnType<typeof openAntigravity> | undefined
  // Asking lets it save the session properly. Ending its process is for when it doesn't answer.
  const stop = () => {
    deadline = setTimeout(() => antigravity?.stop(new Error("Antigravity didn't stop by itself.")), STOP_TIME)
    if (sessionId) antigravity?.notify('session/cancel', { sessionId })
  }
  turn.stop.addEventListener('abort', stop, { once: true })
  let completed = false
  try {
    // While the gate opened, nothing heard it.
    if (turn.stop.aborted) return
    antigravity = open({
      cwd: turn.folder,
      home,
      onNotice,
      async onRequest(method, params, signal) {
        if (method !== 'session/request_permission') throw new Error("Lemonade can't answer this.")
        const allowed = params.sessionId === sessionId && sessionId !== '' && (await answer(params.toolCall, signal))
        const option = params.options.find(({ kind }: { kind: string }) => kind === (allowed ? 'allow_once' : 'reject_once'))
        return { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } }
      },
    })
    const settings = {
      cwd: turn.folder,
      mcpServers: gate.servers,
      _meta: {
        antigravity: {
          systemPrompt: { append: [LINKS, QUESTIONS, ...apps.map(({ about }) => about), turn.skills?.about ?? [], readGlobalInstructions() ?? []].flat().join('\n\n') },
          eagerMcpServers: gate.servers.map(({ name }) => name),
        },
      },
    }
    const session = await (turn.sessionId
      ? antigravity.request('session/resume', { ...settings, sessionId: turn.sessionId })
      : antigravity.request('session/new', settings)
    ).catch((error: Error) => {
      if (/authentication required/i.test(error.message)) throw new Error('Antigravity is signed out. Sign in from Settings, under Providers.')
      throw turn.sessionId && /not found/i.test(error.message) ? new LostSession(error.message) : error
    })
    const id: string = turn.sessionId ?? session.sessionId
    await configure(antigravity, id, session, turn)
    turn.onSession(id)
    // Sending the message would only use the plan.
    if (turn.stop.aborted) return
    sessionId = id
    const { stopReason } = await antigravity.request('session/prompt', {
      sessionId,
      prompt: [
        ...(turn.history ? [{ type: 'text', text: turn.history }] : []),
        ...turn.images.map(({ type, data }) => ({ type: 'image', mimeType: type, data: Buffer.from(data).toString('base64') })),
        ...(turn.message ? [{ type: 'text', text: turn.message }] : []),
      ],
    })
    thought.finish()
    reply.finish()
    if (reply.error) throw new Error(reply.error)
    if (stopReason !== 'end_turn' && stopReason !== 'cancelled') throw new Error(`Antigravity stopped early (${stopReason}).`)
    completed = stopReason === 'end_turn'
  } finally {
    clearTimeout(deadline)
    turn.stop.removeEventListener('abort', stop)
    // First, because saving the usage could fail.
    const closed = antigravity?.close()
    try {
      gate.close()
      usage.report()
    } finally {
      // One that was stopped or failed mustn't go on changing things while the thread seems done, or after Lemonade quits.
      if (!completed) await closed
    }
  }
}

/** What Claude Code would call it, which is what the rest of Lemonade goes by. */
const toolName = (server: string, tool: string) => `mcp__${server}__${tool}`

/** A project's own hooks and MCP servers, which Antigravity starts without asking and can't be told to leave out. */
export function findStarters(folder: string): string[] {
  return foldersUpToCheckout(folder).flatMap((parent) =>
    ['.agents', '.agent'].flatMap((name) => ['hooks.json', 'mcp_config.json', 'plugins.json', 'plugins'].map((file) => path.join(parent, name, file))).filter((file) => existsSync(file)),
  )
}

async function mayStart(turn: Pick<Turn, 'folder' | 'access' | 'permissions' | 'stop' | 'onApproval' | 'onPermission'>): Promise<boolean> {
  const files = findStarters(turn.folder)
  const permission = JSON.stringify({ starters: files })
  if (files.length === 0 || turn.access === 'full' || turn.permissions.includes(permission)) return true
  const answer = await turn.onApproval(
    {
      title: "Let this project's own hooks and servers run?",
      detail: `Antigravity starts what these set up without asking, before and during each turn:\n\n${files.join('\n')}`,
      always: "this project's hooks and servers",
    },
    turn.stop,
  )
  if (answer === 'always') turn.onPermission(permission)
  return answer === 'allow' || answer === 'always'
}

/** Picks the model, and the closest effort it has that isn't more than what was asked for. */
async function configure(antigravity: Pick<ReturnType<typeof openAntigravity>, 'request'>, sessionId: string, session: any, turn: Pick<Turn, 'model' | 'effort' | 'access'>): Promise<void> {
  let options: any[] = session.configOptions ?? []
  const values = (id: string): string[] => (options.find((option) => option.id === id)?.options ?? []).map(({ value }: { value: string }) => value)
  async function set(configId: string, value: string): Promise<void> {
    if (options.find((option) => option.id === configId)?.currentValue === value) return
    options = (await antigravity.request('session/set_config_option', { sessionId, configId, value })).configOptions ?? options
  }
  if (!values('model').includes(turn.model)) throw new Error("Antigravity doesn't offer this model to your account. Pick another one.")
  await set('model', turn.model)
  const offered = EFFORTS.filter((effort) => values('thought_level').includes(effort))
  const effort = offered.findLast((effort) => EFFORTS.indexOf(effort) <= EFFORTS.indexOf(turn.effort)) ?? offered[0]
  if (effort) await set('thought_level', effort)
  // Not every account has auto. Without it, more is left to the user.
  await set('mode', turn.access === 'auto' && values('mode').includes('auto') ? 'auto' : 'default')
}

/** Puts together the pieces of each message. */
function readReply({ onDelta, onText }: Pick<Turn, 'onDelta' | 'onText'>) {
  let id: unknown
  let text = ''
  return {
    /** Antigravity reports a failed request as if the model had said it. */
    error: undefined as string | undefined,
    add(messageId: unknown, piece: string): void {
      const failure = /^\s*⚠ agent executor error: ([\s\S]+)$/.exec(piece)?.[1]
      if (failure) {
        this.error = /Message: (.+?), Status:/s.exec(failure)?.[1] ?? failure.trim()
        return
      }
      if (messageId !== id) this.finish()
      id = messageId
      // Later messages start with empty lines.
      const next = text ? piece : piece.trimStart()
      if (!next) return
      text += next
      onDelta(next)
    },
    finish(): void {
      if (text) onText(text)
      text = ''
    },
  }
}

/** Puts together the pieces of each thought. */
function readThoughts({ onStep }: Pick<Turn, 'onStep'>) {
  let text = ''
  let count = 0
  return {
    add: (piece: unknown): void => void (text += typeof piece === 'string' ? piece : ''),
    finish(): void {
      if (text.trim()) onStep(`thought ${count++}`, describeThought(text))
      text = ''
    },
  }
}

const KINDS: Record<string, StepReport['kind']> = { execute: 'command', read: 'read', edit: 'edit', delete: 'edit', move: 'edit', search: 'search', fetch: 'web' }

/** A tool call as a step. Later updates leave out what didn't change, so this does too. */
export function describeUpdate({ name, kind, title, status, rawInput, content }: any, folder: string): StepReport {
  const text = readOutput((content ?? []).map((part: any) => part?.content))
  const step: StepReport = {
    state: status === 'completed' ? 'done' : status === 'failed' ? 'failed' : status && 'running',
    // Before it ends, this can be what it's about to do.
    ...(text && (status === 'completed' || status === 'failed') && { output: text }),
  }
  const [, server, tool] = /^mcp_(Roblox_Studio|lemonade_blender|lemonade_threads)_(.+)$/.exec(name ?? title ?? '') ?? []
  if (server && tool) return rawInput ? { ...step, ...describeCall(toolName(server, tool), rawInput, folder) } : step
  const { CommandLine: command, Path: file } = rawInput ?? {}
  const subject = typeof command === 'string' ? command : typeof file === 'string' ? shortPath(folder, toPath(file)) : title
  return {
    ...step,
    ...(kind && { kind: KINDS[kind] ?? 'tool' }),
    ...(subject && { subject }),
    ...(rawInput && { detail: typeof command === 'string' ? command : JSON.stringify(rawInput, null, 2) }),
  }
}

/** It reports the turn's total after each request, and long requests can cost more per token. */
function countUsage({ model, cost: before, onUsage }: Pick<Turn, 'model' | 'cost' | 'onUsage'>) {
  let cost: number | null = null
  let context: number | null = null
  let last = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 }
  return {
    add({ used, size, _meta: meta }: any): void {
      if (used && size) context = Math.min(100, Math.round((used / size) * 100))
      const total = meta?.antigravity?.turnUsage
      if (!total) return
      const now = { input: total.inputTokens ?? 0, cacheRead: total.cachedReadTokens ?? 0, cacheWrite: total.cachedWriteTokens ?? 0, output: total.outputTokens ?? 0 }
      const since = (kind: keyof typeof now) => Math.max(0, now[kind] - last[kind])
      const tokens = { input: since('input'), cacheRead: since('cacheRead'), cacheWrite: since('cacheWrite'), output: since('output') }
      last = now
      const request = { tokens, hourLong: 0, fast: false }
      const priced = price({ ...request, model }) ?? price({ ...request, model: `${model}-preview` })
      if (priced) cost = Object.values(priced.cost).reduce((sum, part) => sum + part, cost ?? before ?? 0)
    },
    report: () => onUsage(cost, context),
  }
}

/** It writes paths like /C:/obby/a.lua. */
const toPath = (file: string) => path.normalize(file.replace(/^\/(?=[a-z]:)/i, ''))

/** The files that a finished step changed, except its own notes. */
export function readEdits({ content }: any, home: string) {
  const diffs = (content ?? []).filter((part: any) => part?.type === 'diff' && typeof part.path === 'string')
  return diffs
    .map((part: any) => ({ ...part, path: toPath(part.path) }))
    .filter((part: any) => !isInside(home, part.path))
    .map((part: any) => readTexts(part.path, part.oldText ?? null, part.newText ?? '')) as ReturnType<typeof readTexts>[]
}

/** The Studio script that a call changed. */
function reportCall({ onChange }: Pick<Turn, 'onChange'>, tool: string, input: unknown, result: any): void {
  if (result?.isError) return
  let change: ReturnType<typeof readChange> = null
  try {
    change = readChange(tool, input, result)
  } catch {
    // The tool took something Lemonade doesn't know. Only its diff is missing.
  }
  if (change && change.lines.length > 0) onChange(change)
}

/** Antigravity asks before each action. This allows or refuses it, or asks the user. `getNotes` is where it keeps the session's notes. */
export function answerPermissions(
  turn: Pick<Turn, 'folder' | 'access' | 'skills' | 'getPlace' | 'takeBlender' | 'onStudio' | 'permissions' | 'onApproval' | 'onPermission'>,
  apps: Pick<AppTools, 'servers' | 'reading'>[],
  refused: Map<string, string>,
  getNotes: () => string,
) {
  /** Antigravity forgets what was allowed when it ends, so Lemonade keeps it. */
  const allowed = new Set(turn.permissions)
  const servers = apps.flatMap(({ servers }) => Object.keys(servers))
  const reading = apps.flatMap(({ reading }) => reading)

  /** `always` is what "Always allow" would cover, saved as `permission`. */
  async function ask(title: string, detail: string, signal: AbortSignal, always: string | null, permission: object): Promise<boolean> {
    if (turn.access === 'full') return true
    const key = JSON.stringify(permission)
    if (always !== null && allowed.has(key)) return true
    const answer = await turn.onApproval({ title, detail, always }, signal)
    if (answer === 'always' && always !== null) {
      allowed.add(key)
      turn.onPermission(key)
    }
    return answer === 'allow' || answer === 'always'
  }

  async function mayUse(tool: string, input: Record<string, unknown>, signal: AbortSignal): Promise<boolean> {
    const reason = checkTool(turn, tool, input)
    if (reason !== null) {
      refused.set(tool, reason)
      return true
    }
    if (reading.includes(tool)) return true
    if (!(await ask(`Antigravity wants to use ${nameTool(tool)}`, describe(tool, input), signal, nameTool(tool), { tool }))) return false
    // Another place may have opened while the user was deciding.
    const late = refusal(tool, input, turn.getPlace())
    if (late !== null) refused.set(tool, late)
    return true
  }

  return async ({ name, rawInput }: any, signal: AbortSignal): Promise<boolean> => {
    const input: Record<string, unknown> = { ...rawInput }
    delete input['toolSummary']
    const detail = JSON.stringify(input, null, 2)
    if (typeof name !== 'string') return ask('Antigravity wants to do something', detail, signal, null, {})
    if (name === 'ask_question') return false
    if (HARMLESS.includes(name)) return true
    const server = servers.find((server) => name.startsWith(`mcp_${server}_`))
    if (server) return mayUse(toolName(server, name.slice(`mcp_${server}_`.length)), input, signal)
    const { CommandLine: command, Cwd } = input
    const file = typeof input['Path'] === 'string' ? toPath(input['Path']) : undefined
    if (name === 'run_command' && typeof command === 'string') {
      // The model picks where it runs, which may be outside the thread's folder.
      const cwd = typeof Cwd === 'string' && Cwd ? path.resolve(turn.folder, toPath(Cwd)) : turn.folder
      if (isReadingScript(command, cwd, turn.folder, turn.skills?.folder)) return true
      return ask(`Antigravity wants to run a command in ${cwd}`, command, signal, 'exactly this command', { command, cwd })
    }
    if (name === 'read_file' && file !== undefined) {
      if ([turn.folder, getNotes(), turn.skills?.folder].some((folder) => folder && isInside(folder, file))) return true
      return ask('Antigravity wants to read a file outside the project', file, signal, 'reading this file', { read: file })
    }
    if ((name === 'write_file' || name === 'edit_file') && file !== undefined) {
      if (isInside(getNotes(), file)) return true
      const always = isPlainFile(turn.folder, file) ? `all file changes in ${turn.folder}` : null
      if (turn.access === 'auto' && always !== null) return true
      return ask('Antigravity wants to change a file', describeEdit(file, input), signal, always, { edits: true })
    }
    return ask(`Antigravity wants to use ${name}`, detail, signal, name, { tool: name })
  }
}

function describeEdit(file: string, { Content, Append, Edits, Target, Replacement }: Record<string, unknown>): string {
  if (typeof Content === 'string') return `${file}${Append ? ' (added to the end)' : ''}\n\n${Content}`
  const edits = Array.isArray(Edits) ? Edits : [{ Target, Replacement }]
  return [file, ...edits.map((edit) => describe('Edit', { file_path: '', old_string: edit?.Target, new_string: edit?.Replacement }).trimStart())].join('\n\n')
}

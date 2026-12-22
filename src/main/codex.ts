import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { BLENDER_SERVER, blenderTools } from './blender.ts'
import { readChange, readPatch } from './changes.ts'
import { checkTool, describe, LINKS, LostSession, nameTool, type AppTools, type Turn } from './claude.ts'
import { openCodex } from './codexServer.ts'
import { DELEGATE_SERVER, delegateTools } from './delegate.ts'
import { openGate, type Gate } from './gate.ts'
import { readInstructions } from './instructions.ts'
import { isPlainFile } from './paths.ts'
import { price } from './prices.ts'
import { systemProgram } from './processes.ts'
import { isReading, readScript } from './reading.ts'
import { refusal, ROBLOX_SERVER, robloxTools } from './roblox.ts'
import { SLOW_TIME } from './servers.ts'
import { describeCall, describeThought, readOutput, shortPath, type StepReport } from './steps.ts'

const STOP_TIME = 5000

/** Codex runs other tools from scripts, which only wait a few seconds. Then the model has to keep asking, and can give up without a word. */
const DIRECT = { 'features.code_mode.direct_only_tool_namespaces': [`mcp__${DELEGATE_SERVER}`] }

/** Resolves when Codex is done, and rejects if the turn failed. */
export async function runCodexTurn(turn: Turn, open = openCodex): Promise<void> {
  const own = [blenderTools(turn.getBlender, turn.folder), delegateTools(turn.delegate)].filter((tools) => tools !== null)
  const roblox = robloxTools(turn.getPlace())
  const apps = roblox ? [roblox, ...own] : own
  const answer = answerRequests(turn, apps.flatMap(({ reading }) => reading), review)
  const usage = countUsage(turn)
  /** Edits by ID, because Codex doesn't repeat them when it asks. */
  const edits = new Map<string, Patch[]>()
  /** The thread that reviews calls in auto. Codex can't review for one that's working, or for every call while Lemonade answers. */
  let reviewer: Promise<string> | undefined
  let threadId = ''
  let turnId = ''
  let finish!: (turn: any) => void
  const finished = new Promise<any>((resolve) => (finish = resolve))

  function onNotice(method: string, params: any): void {
    const item = params?.item
    if (method === 'item/started' && item?.type === 'fileChange') edits.set(item.id, item.changes)
    if (method === 'item/completed') for (const change of readItem(item)) if (change.lines.length > 0) turn.onChange(change)
    // The rest is only about this thread. Subagents have their own.
    if (!threadId || params?.threadId !== threadId) return
    if ((method === 'item/started' || method === 'item/completed') && item?.id) {
      const step = describeItem(item, method === 'item/completed', turn.folder)
      if (step) turn.onStep(item.id, step)
    }
    if (method === 'turn/started') {
      turnId = params.turn.id
      if (turn.stop.aborted) interrupt()
    } else if (method === 'item/agentMessage/delta') turn.onDelta(params.delta)
    else if (method === 'item/completed' && item?.type === 'agentMessage' && item.text) turn.onText(item.text)
    // Codex repeats the last turn's usage when it resumes a thread.
    else if (method === 'thread/tokenUsage/updated' && params.turnId === turnId) usage.add(params.tokenUsage)
    else if (method === 'turn/completed') finish(params.turn)
  }

  const codex = open({
    cwd: turn.folder,
    onNotice,
    onRequest: (method, params, signal) =>
      answer(method, params, signal, edits.get(params.itemId) ?? [], (text) => {
        const input = [{ type: 'text', text, text_elements: [] }]
        codex.request('turn/steer', { threadId: params.threadId, expectedTurnId: params.turnId, input }).catch(() => {})
      }),
  })
  /** Whether Codex's own reviewer allows a call. */
  async function review({ name, namespace, input }: ToolCall): Promise<boolean> {
    try {
      const { assessment } = await codex.request('thread/guardianReview', {
        threadId: await reviewer,
        toolCall: {
          call_id: randomUUID(),
          name,
          ...(namespace && { namespace }),
          ...(typeof input === 'string' ? { type: 'custom_tool_call', input } : { type: 'function_call', arguments: JSON.stringify(input) }),
        },
        rootEvidence: {
          messages: turn.message ? [{ role: 'user', text: turn.message }] : [],
          missingUserInstructions: turn.sessionId !== null || turn.history !== null || turn.images.length > 0,
          missingAssistantContext: true,
        },
      })
      return assessment.outcome === 'allow'
    } catch {
      // The user decides instead.
      return false
    }
  }
  const giveUp = () => codex.stop(new Error("Codex didn't stop by itself."))
  const interrupt = () => void codex.request('turn/interrupt', { threadId, turnId }).catch(giveUp)
  // Asking lets Codex save the session properly. Ending its process is for when it doesn't answer.
  let deadline: NodeJS.Timeout | undefined
  let gate: Gate | undefined
  const stop = () => {
    deadline = setTimeout(giveUp, STOP_TIME)
    if (turnId) interrupt()
  }
  turn.stop.addEventListener('abort', stop, { once: true })
  let completed = false
  try {
    const { account, requiresOpenaiAuth } = await codex.request('account/read')
    if (!account && requiresOpenaiAuth) throw new Error('Codex is signed out. Sign in from Settings, under Providers.')
    // Codex can only reach Lemonade's own tools over HTTP.
    if (own.length > 0) gate = await openGate({ servers: Object.assign({}, ...own.map(({ servers }) => servers)), check: (server, name, input) => checkTool(turn, toolName(server, name), input), onResult: () => {} })
    const settings = {
      cwd: turn.folder,
      model: turn.model,
      // Every command and edit asks Lemonade, which knows what the user allowed. A sandbox would still hold back
      // what they allow, and Codex's simple one for Windows lets programs reach the network without asking.
      approvalPolicy: 'untrusted',
      approvalsReviewer: 'user',
      sandbox: 'danger-full-access',
      config: { ...serverConfig(apps, gate?.servers), ...DIRECT, ...distrust(turn.folder) },
    }
    if (turn.access === 'auto') {
      reviewer = codex.request('thread/start', { ...settings, ephemeral: true }).then(({ thread }) => thread.id)
      // Each review finds out by itself.
      reviewer.catch(() => {})
    }
    const { thread, serviceTier } = turn.sessionId
      ? await codex.request('thread/resume', { ...settings, threadId: turn.sessionId, excludeTurns: true }).catch((error: Error) => {
          throw /no rollout found/i.test(error.message) ? new LostSession(error.message) : error
        })
      : await codex.request('thread/start', settings)
    threadId = thread.id
    usage.fast = ['fast', 'priority'].includes(serviceTier)
    turn.onSession(threadId)
    // Sending the message would only use the plan.
    if (turn.stop.aborted) return
    // Only once, because the thread keeps it.
    const instructions = turn.sessionId ? null : readInstructions('codex', turn.folder)
    await codex.request('turn/start', {
      threadId,
      model: turn.model,
      effort: turn.effort,
      // Without this, Codex says nothing about what it thinks.
      summary: 'auto',
      input: [
        ...(turn.history ? [{ type: 'text', text: turn.history, text_elements: [] }] : []),
        ...turn.images.map(({ type, data }) => ({ type: 'image', url: `data:${type};base64,${Buffer.from(data).toString('base64')}` })),
        ...(turn.message ? [{ type: 'text', text: turn.message, text_elements: [] }] : []),
      ],
      // Not the thread's instructions, which stay as they were when it's resumed. Studio's ID doesn't.
      additionalContext: {
        lemonade: { kind: 'application', value: [LINKS, ...apps.map(({ about }) => about), turn.skills?.about ?? []].flat().join('\n\n') },
        ...(instructions && { project: { kind: 'application', value: instructions } }),
      },
    })
    const { status, error } = await Promise.race([finished, codex.failed])
    if (status === 'failed') throw new Error(error?.message ?? 'Codex stopped early.')
    completed = status === 'completed'
  } finally {
    clearTimeout(deadline)
    turn.stop.removeEventListener('abort', stop)
    // First, because saving the usage could fail.
    const closed = codex.close()
    try {
      gate?.close()
      usage.report()
    } finally {
      // One that was stopped or failed mustn't go on changing things while the thread seems done, or after Lemonade quits.
      if (!completed) await closed
    }
  }
}

type Patch = Parameters<typeof readPatch>[0]

/** The files or Studio scripts that a finished step changed. */
function readItem(item: any) {
  if (item?.status !== 'completed') return []
  if (item.type === 'fileChange') return (item.changes as Patch[]).map(readPatch)
  if (item.type !== 'mcpToolCall' || item.result?.isError) return []
  try {
    return [readChange(toolName(item.server, item.tool), readArguments(item.arguments), item.result)].filter((change) => change !== null)
  } catch {
    // The tool took something Lemonade doesn't know. Only its diff is missing.
    return []
  }
}

/** One of Codex's items as a step, or null if it isn't one, as with messages. */
export function describeItem(item: any, ended: boolean, folder: string): StepReport | null {
  const state = !ended ? 'running' : item.status === 'failed' || item.status === 'declined' ? 'failed' : 'done'
  if (item.type === 'reasoning') {
    const text = (item.summary?.length ? item.summary : (item.content ?? [])).join('\n\n')
    return ended && text.trim() ? describeThought(text) : null
  }
  if (item.type === 'commandExecution') {
    const script = readScript(item.command) ?? item.command
    // Codex's own guess at what the command is for, which is good enough to name it.
    const actions: any[] = item.commandActions ?? []
    const all = (...types: string[]) => actions.length > 0 && actions.every(({ type }) => types.includes(type))
    const about = all('read')
      ? { kind: 'read' as const, subject: actions.map(({ path, name }) => (path ? shortPath(folder, path) : name)).join(', ') }
      : all('search') && actions.every(({ query }) => query)
        ? { kind: 'search' as const, subject: actions.map(({ query }) => query).join(', ') }
        : { kind: 'command' as const, subject: script }
    const code = ended && item.exitCode ? `Exit code ${item.exitCode}` : ''
    return { ...about, state, detail: script, output: [item.aggregatedOutput?.trimEnd(), code].filter(Boolean).join('\n') }
  }
  if (item.type === 'fileChange') {
    const changes = (item.changes as Patch[]).map(readPatch)
    return { kind: 'edit', subject: changes.map(({ file }) => shortPath(folder, file)).join(', '), state, detail: changes.map(({ file, lines }) => [file, '', ...lines].join('\n')).join('\n\n') }
  }
  if (item.type === 'mcpToolCall') {
    const about = describeCall(toolName(item.server, item.tool), readArguments(item.arguments), folder)
    return { ...about, state: ended && item.result?.isError ? 'failed' : state, output: readOutput(item.result?.content) ?? item.error?.message }
  }
  if (item.type === 'webSearch') return { kind: 'web', subject: item.query || 'the web', state }
  if (item.type === 'collabAgentToolCall') return { kind: 'agent', subject: item.prompt || item.tool, state, detail: item.prompt }
  if (item.type === 'dynamicToolCall') return { kind: 'tool', subject: item.tool, state, detail: JSON.stringify(item.arguments, null, 2) }
  return null
}

/** Codex sends a tool's input as text at times. */
function readArguments(input: unknown): Record<string, unknown> {
  try {
    return Object(typeof input === 'string' ? JSON.parse(input) : input)
  } catch {
    return {}
  }
}

/** What Claude Code would call it, which is what the rest of Lemonade goes by. */
const toolName = (server: string, tool: string) => `mcp__${server}__${tool}`

/** Prices each request by itself, because long ones can cost more per token. Leaves out subagents. */
function countUsage({ model, cost: before, onUsage }: Pick<Turn, 'model' | 'cost' | 'onUsage'>) {
  let cost: number | null = null
  let context: number | null = null
  let total = 0
  return {
    fast: false,
    add({ total: { totalTokens }, last, modelContextWindow }: any): void {
      // The same request can be reported twice.
      if (totalTokens === total) return
      total = totalTokens
      if (modelContextWindow) context = Math.min(100, Math.round((last.totalTokens / modelContextWindow) * 100))
      const cacheRead = last.cachedInputTokens
      const cacheWrite = last.cacheWriteInputTokens ?? 0
      const input = Math.max(0, last.inputTokens - cacheRead - cacheWrite)
      const priced = price({ model, tokens: { input, cacheRead, cacheWrite, output: last.outputTokens }, hourLong: 0, fast: this.fast })
      if (priced) cost = Object.values(priced.cost).reduce((sum, part) => sum + part, cost ?? before ?? 0)
    },
    report: () => onUsage(cost, context),
  }
}

/**
 * Replaces whatever the user's own settings say about these servers, so that every call asks Lemonade,
 * even in threads that can't use them. Tools that were always allowed in Codex would skip the wrong-place block.
 * `gated` are those it reaches through the gate.
 */
export function serverConfig(apps: Pick<AppTools, 'servers'>[], gated: Gate['servers'] = []): Record<string, object> {
  const servers: Record<string, object> = Object.assign({}, ...apps.map(({ servers }) => servers))
  for (const { name, url, headers } of gated) servers[name] = { url, http_headers: Object.fromEntries(headers.map(({ name, value }) => [name, value])) }
  return Object.fromEntries(
    [ROBLOX_SERVER, BLENDER_SERVER, DELEGATE_SERVER].map((name) => {
      const server = servers[name]
      return [
        `mcp_servers.${name}`,
        server
          ? { ...server, default_tools_approval_mode: 'prompt', startup_timeout_sec: 60, tool_timeout_sec: name === DELEGATE_SERVER ? SLOW_TIME / 1000 : 600 }
          : { command: systemProgram('cmd.exe'), enabled: false },
      ]
    }),
  )
}

/**
 * Codex trusts a folder by itself once a thread starts there, and then a project's own rules could allow commands
 * without asking Lemonade. A trusted folder above counts too. It saves folders in lowercase, and this has to win over those.
 */
export function distrust(folder: string): { projects: Record<string, object> } {
  const folders = [folder]
  while (path.dirname(folders[0]!) !== folders[0]) folders.unshift(path.dirname(folders[0]!))
  return { projects: Object.fromEntries(folders.flatMap((name) => [name, name.toLowerCase()]).map((name) => [name, { trust_level: 'untrusted' }])) }
}

/** A call as Codex itself would make it, for its reviewer. */
interface ToolCall {
  name: string
  /** The MCP server's, if it's from one. */
  namespace?: string
  /** Text for a patch, which isn't called with arguments. */
  input: Record<string, unknown> | string
}

/** Changes in the format that Codex's own model writes them in. */
function writePatch(patches: Patch[]): string {
  const parts = patches.map(({ path, kind, diff }) => {
    if (kind.type === 'delete') return `*** Delete File: ${path}`
    if (kind.type === 'add') return `*** Add File: ${path}\n${diff.trimEnd().replace(/^/gm, '+')}`
    return [`*** Update File: ${path}`, kind.move_path && `*** Move to: ${kind.move_path}`, diff.trimEnd()].filter(Boolean).join('\n')
  })
  return ['*** Begin Patch', ...parts, '*** End Patch'].join('\n')
}

/** Codex asks before each command, edit and tool call. This refuses, allows, has `review` decide or asks the user. */
export function answerRequests(turn: Pick<Turn, 'folder' | 'access' | 'skills' | 'getPlace' | 'takeBlender' | 'onStudio' | 'permissions' | 'onApproval' | 'onPermission'>, reading: string[], review: (call: ToolCall) => Promise<boolean>) {
  /** Codex forgets what was allowed when it ends, so Lemonade keeps it. */
  const allowed = new Set(turn.permissions)

  /** `always` is what "Always allow" would cover, saved as `permission`. Without a `call`, auto leaves it to the user. */
  async function ask(title: string, detail: string, signal: AbortSignal, always: string | null, permission: object, call?: ToolCall): Promise<boolean> {
    if (turn.access === 'full') return true
    const key = JSON.stringify(permission)
    if (always !== null && allowed.has(key)) return true
    if (turn.access === 'auto' && call && (await review(call))) return true
    const answer = await turn.onApproval({ title, detail, always }, signal)
    if (answer === 'always' && always !== null) {
      allowed.add(key)
      turn.onPermission(key)
    }
    return answer === 'allow' || answer === 'always'
  }

  function mayRun({ kind, command, cwd, reason, additionalPermissions, networkApprovalContext }: any, signal: AbortSignal): Promise<boolean> | boolean {
    // Anything but a plain command, such as typing into one that's running.
    const plain = kind === 'command' && Boolean(command) && !additionalPermissions && !networkApprovalContext
    if (plain && isReading(command, cwd ?? '', turn.folder, turn.skills?.folder)) return true
    const script = command && (readScript(command) ?? command)
    const call = plain ? { name: 'exec_command', input: { cmd: script, workdir: cwd } } : undefined
    const detail = [script, reason, !plain && JSON.stringify({ kind, additionalPermissions, networkApprovalContext }, null, 2)]
    // The folder isn't in the details, where a command could pretend to be in another.
    return ask(`Codex wants to run a command in ${cwd ?? 'an unknown folder'}`, detail.filter(Boolean).join('\n\n'), signal, plain ? 'exactly this command' : null, { command, cwd }, call)
  }

  function mayEdit({ reason, grantRoot }: any, patches: Patch[], signal: AbortSignal): Promise<boolean> | boolean {
    const files = patches.flatMap(({ path, kind }) => [path, kind.move_path ?? []].flat())
    const always = files.length > 0 && files.every((file) => isPlainFile(turn.folder, file)) && !grantRoot ? `all file changes in ${turn.folder}` : null
    // An edit's old text is kept with the thread, but a file that's gone is easy to miss.
    const deletes = patches.some(({ kind }) => kind.type === 'delete')
    if (turn.access === 'auto' && always !== null && !deletes) return true
    const parts = patches.map(({ path, kind, diff }) => `${kind.type} ${path}${kind.move_path ? ` → ${kind.move_path}` : ''}\n\n${diff}`)
    const detail = [reason, grantRoot && `Wants to change anything in ${grantRoot}`, ...parts].filter(Boolean).join('\n\n')
    return ask('Codex wants to change files', detail || 'It didn’t say which.', signal, always, { edits: true }, always !== null ? { name: 'apply_patch', input: writePatch(patches) } : undefined)
  }

  /** Returns why it was refused, or whether the user allowed it. */
  async function mayUse(server: string, name: string, input: Record<string, unknown>, signal: AbortSignal): Promise<string | boolean> {
    const tool = toolName(server, name)
    const refused = checkTool(turn, tool, input)
    if (refused !== null) return refused
    if (reading.includes(tool)) return true
    if (!(await ask(`Codex wants to use ${nameTool(tool)}`, describe(tool, input), signal, nameTool(tool), { tool }, { name, namespace: `mcp__${server}`, input }))) return false
    // Another place may have opened while the user was deciding.
    return refusal(tool, input, turn.getPlace()) ?? true
  }

  /** `tell` gives Codex a message, because it can't be given a reason with the answer. */
  return async (method: string, params: any, signal: AbortSignal, patches: Patch[], tell: (text: string) => void): Promise<object> => {
    if (method === 'item/commandExecution/requestApproval') return { decision: (await mayRun(params, signal)) ? 'accept' : 'decline' }
    if (method === 'item/fileChange/requestApproval') return { decision: (await mayEdit(params, patches, signal)) ? 'accept' : 'decline' }
    if (method === 'mcpServer/elicitation/request') {
      const { serverName, _meta: meta } = params
      // Servers can also ask the user questions, which Lemonade can't show.
      if (meta?.codex_approval_kind !== 'mcp_tool_call' || !meta.tool_name) return { action: 'decline', content: null, _meta: null }
      const answer = await mayUse(serverName, meta.tool_name, meta.tool_params ?? {}, signal)
      if (typeof answer === 'string') tell(`Lemonade refused the ${meta.tool_name} call, not the user. ${answer}`)
      return answer === true ? { action: 'accept', content: {}, _meta: null } : { action: 'decline', content: null, _meta: null }
    }
    if (method === 'item/permissions/requestApproval') return { permissions: {}, scope: 'turn' }
    if (method === 'item/tool/requestUserInput') return { answers: {} }
    throw new Error("Lemonade can't answer this.")
  }
}

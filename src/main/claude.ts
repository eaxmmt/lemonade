import type { CanUseTool, HookCallback, Options, PermissionUpdate, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { Access, Answer, Approval, Change, Image, ModelSettings, Place } from '../shared.ts'
import { findAgent } from './agents.ts'
import { blenderRefusal, blenderTools } from './blender.ts'
import type { AskBlender } from './blenderLink.ts'
import { readChange } from './changes.ts'
import { DELEGATE_TOOL, delegateTools, type Delegate } from './delegate.ts'
import { readInstructions } from './instructions.ts'
import { isStudioTool, refusal, robloxTools } from './roblox.ts'
import { forClaude, openServers, type OwnServer } from './servers.ts'
import type { Skills } from './skills.ts'
import { describeCall, describeThought, readOutput, type StepReport } from './steps.ts'

/** One message to an agent, and what to do with what it says back. */
export interface Turn extends ModelSettings {
  folder: string
  /** The thread's place, if it's open in Studio right now. */
  getPlace: () => Place | null
  /** Blender, if it's open right now. */
  getBlender: () => AskBlender | null
  /** Keeps Blender for this thread until the turn ends. False if another thread has it. */
  takeBlender: () => boolean
  /** Has another agent do a task. Null in a thread that's doing one itself. */
  delegate: Delegate | null
  /** The user's skills. A thread doesn't know them, so they're added when its turn starts. */
  skills?: Skills
  /** The agent is using Studio's tools. */
  onStudio: () => void
  /** May be empty if there are images. */
  message: string
  images: Image[]
  /** What was said before, if the session doesn't have it. It isn't the user's own words. */
  history: string | null
  /** The session to carry on, or null to start one. */
  sessionId: string | null
  /** What the session cost before this turn, in dollars, if that's known. */
  cost: number | null
  access: Access
  /** Everything `onPermission` was given in this thread. */
  permissions: string[]
  /** Aborts when the user stops the turn. It may still say a little more before it ends. */
  stop: AbortSignal
  onSession: (sessionId: string) => void
  /** A piece of text that's still being written. */
  onDelta: (text: string) => void
  /** A finished piece of text. It repeats what `onDelta` already sent. */
  onText: (text: string) => void
  /** Something the agent started doing or, with the same key again, more about it. */
  onStep: (key: string, step: StepReport) => void
  /** Asks the user. The signal aborts if the answer stops mattering. */
  onApproval: (request: Omit<Approval, 'id'>, signal: AbortSignal) => Promise<Answer>
  /** An edit that was just made. */
  onChange: (change: Omit<Change, 'id'>) => void
  /** The whole session's estimated cost in dollars and how full its context is, or null for what isn't known. */
  onUsage: (cost: number | null, context: number | null) => void
  /** Something to always allow in this thread from now on. */
  onPermission: (permission: string) => void
  /** What the CLI calls the session. */
  onTitle: (title: string) => void
}

/** The CLI no longer has the turn's session, so the message wasn't sent. Claude Code deletes sessions that weren't used for a month. */
export class LostSession extends Error {}

/** What an app that's open lets an agent do. */
export interface AppTools {
  servers: Record<string, { command: string; args: string[]; env?: Record<string, string> } | OwnServer>
  /** The tools that don't ask first. */
  reading: string[]
  /** What to tell the agent. */
  about: string
}

/** Without this, agents mention files as plain text. */
export const LINKS =
  'Your replies are shown as Markdown, and clicking a link to a file opens it. Link the files you mention by their full path with forward slashes, adding the line if one matters, as in [setup.ts:42](C:/obby/src/setup.ts:42). Put < > around a path with spaces.'

/** Resolves when Claude is done, and rejects if the turn failed. */
export async function runTurn(turn: Turn): Promise<void> {
  const claude = findAgent('claude')
  if (!claude) throw new Error("Claude Code isn't installed.")
  // Loaded only once it's needed, because it takes about 20 MB.
  const { getSessionInfo, query } = await import('@anthropic-ai/claude-agent-sdk')
  if (turn.stop.aborted) return

  const abortController = new AbortController()
  const apps = [robloxTools(turn.getPlace()), blenderTools(turn.getBlender, turn.folder), delegateTools(turn.delegate)].filter((tools) => tools !== null)
  const servers = openServers(Object.assign({}, ...apps.map(({ servers }) => servers)))
  const messages = query({
    prompt: turn.images.length > 0 || turn.history ? inParts(turn) : turn.message,
    options: {
      pathToClaudeCodeExecutable: claude,
      cwd: turn.folder,
      abortController,
      model: turn.model,
      effort: turn.effort,
      ...(turn.sessionId && { resume: turn.sessionId }),
      ...contextOptions(turn.folder, [...apps, ...(turn.skills ? [turn.skills] : [])]),
      mcpServers: forClaude(servers),
      allowedTools: apps.flatMap(({ reading }) => reading),
      hooks: { PreToolUse: [{ hooks: [refuse(turn)] }], PostToolUse: [{ hooks: [reportChange(turn)] }] },
      ...permissionOptions(turn.permissions, turn.access, turn.skills?.folder),
      // Keeps allowed commands off the command line, where other users of the PC could read them.
      settingsDelivery: 'initialize',
      canUseTool: askUser(turn),
      // Its questions need answers that Allow and Deny can't give, so Claude asks in its reply instead.
      disallowedTools: ['AskUserQuestion'],
      includePartialMessages: true,
      // Newer models keep their thoughts to themselves otherwise.
      extraArgs: { 'thinking-display': 'summarized' },
    },
  })
  // Asking lets Claude save the session properly. Ending its process is for when it doesn't answer.
  let deadline: NodeJS.Timeout | undefined
  const stop = () => {
    deadline = setTimeout(() => abortController.abort(), 5000)
    messages.interrupt().catch(() => abortController.abort())
  }
  turn.stop.addEventListener('abort', stop, { once: true })
  let session = turn.sessionId
  const onSession = (id: string) => {
    session = id
    turn.onSession(id)
  }
  try {
    await readTurn(messages, { ...turn, onSession }, async () => (await messages.getContextUsage()).percentage)
    // Claude Code names sessions by itself, but not those that only say something like "test".
    const info = session === null ? undefined : await getSessionInfo(session, { dir: turn.folder }).catch(() => undefined)
    if (info?.customTitle) turn.onTitle(info.customTitle)
  } catch (error) {
    throw turn.sessionId && /^Error: (Claude Code returned an error result: )?No conversation found with session ID/.test(String(error)) ? new LostSession(String(error)) : error
  } finally {
    clearTimeout(deadline)
    turn.stop.removeEventListener('abort', stop)
    servers.close()
  }
}

/** The project's own settings are left out, because their hooks and servers would run without asking. Its instructions aren't. */
export function contextOptions(folder: string, apps: Pick<AppTools, 'about'>[]) {
  const append = [LINKS, ...apps.map(({ about }) => about), readInstructions('claude', folder) ?? []].flat().join('\n\n')
  return { systemPrompt: { type: 'preset', preset: 'claude_code', append }, settingSources: ['user'] } satisfies Options
}

/** Why the turn may not use a tool, or null if it may. */
export function checkTool(turn: Pick<Turn, 'getPlace' | 'takeBlender' | 'onStudio'>, tool: string, input: unknown): string | null {
  const reason = refusal(tool, input, turn.getPlace()) ?? blenderRefusal(tool, turn.takeBlender)
  if (reason === null && isStudioTool(tool)) turn.onStudio()
  return reason
}

/** Runs before every call, even ones that are always allowed or come from a subagent. */
export function refuse(turn: Pick<Turn, 'getPlace' | 'takeBlender' | 'onStudio'>): HookCallback {
  return async (event) => {
    if (event.hook_event_name !== 'PreToolUse') return {}
    const reason = checkTool(turn, event.tool_name, event.tool_input)
    if (reason === null) return {}
    return {
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    }
  }
}

/** Tells the turn about every edit, even ones a subagent made. */
function reportChange({ onChange }: Turn): HookCallback {
  return async (event) => {
    if (event.hook_event_name !== 'PostToolUse') return {}
    const change = readChange(event.tool_name, event.tool_input, event.tool_response)
    if (change && change.lines.length > 0) onChange(change)
    return {}
  }
}

export async function* inParts({ message, images, history }: Pick<Turn, 'message' | 'images' | 'history'>): AsyncGenerator<SDKUserMessage> {
  yield {
    type: 'user',
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [
        ...(history ? [{ type: 'text' as const, text: history }] : []),
        ...images.map(({ type, data }) => ({
          type: 'image' as const,
          source: {
            type: 'base64' as const,
            media_type: type as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp',
            data: Buffer.from(data).toString('base64'),
          },
        })),
        // Claude refuses empty text.
        ...(message ? [{ type: 'text' as const, text: message }] : []),
      ],
    },
  }
}

/** Allows reading what's in a folder. Claude Code writes C:\obby as //c/obby in its rules. */
const readRule = (folder: string) => `Read(${folder.replace(/^([a-z]):/i, (_, drive: string) => `//${drive.toLowerCase()}`).replaceAll('\\', '/').replace(/[()]/g, '\\$&')}/**)`

/** Sessions don't remember what was allowed, so each turn says it again. `readable` is a folder that never asks to be read. */
export function permissionOptions(permissions: string[], access: Access, readable?: string) {
  const allow = readable ? [readRule(readable)] : []
  const additionalDirectories: string[] = []
  let permissionMode: 'default' | 'acceptEdits' = 'default'
  for (const update of permissions.map((permission) => JSON.parse(permission) as PermissionUpdate)) {
    if (update.type === 'addRules') {
      for (const { toolName, ruleContent } of update.rules) {
        // Brackets mark where a rule's content starts and ends.
        allow.push(ruleContent === undefined ? toolName : `${toolName}(${ruleContent.replace(/[\\()]/g, '\\$&')})`)
      }
    } else if (update.type === 'addDirectories') additionalDirectories.push(...update.directories)
    else if (update.type === 'setMode') permissionMode = 'acceptEdits'
  }
  const settings = { permissions: { allow } }
  // `refuse` still runs before every call in both of these.
  if (access === 'full') return { permissionMode: 'bypassPermissions', allowDangerouslySkipPermissions: true, additionalDirectories, settings } satisfies Options
  if (access === 'auto') return { permissionMode: 'auto', additionalDirectories, settings } satisfies Options
  return { permissionMode, additionalDirectories, settings } satisfies Options
}

export const nameTool = (tool: string) =>
  tool.replace(/^mcp__Roblox_Studio__/, "Studio's ").replace(/^mcp__lemonade_blender__/, "Blender's ").replace(/^mcp__lemonade_threads__/, "Lemonade's ").replace(/^mcp__(.+?)__/, "$1's ")

/** Says what a suggested permission covers, or null if it isn't one Lemonade can offer. */
function covers(update: PermissionUpdate): string | null {
  if (update.type === 'addRules' && update.behavior === 'allow') {
    return update.rules.map((rule) => [nameTool(rule.toolName), rule.ruleContent].filter(Boolean).join(': ')).join(', ')
  }
  if (update.type === 'addDirectories') return `access to ${update.directories.join(', ')}`
  if (update.type === 'setMode' && update.mode === 'acceptEdits') return "all file changes in this thread's folders"
  return null
}

/** Claude Code calls this for whatever its own rules don't already allow or refuse. */
export function askUser(turn: Pick<Turn, 'getPlace' | 'onApproval' | 'onPermission'>): CanUseTool {
  return async (tool, input, { title, displayName, signal, suggestions = [], suppressAlwaysAllowRule }) => {
    const covered = suggestions.map(covers)
    const always = suppressAlwaysAllowRule || covered.includes(null) ? null : covered.join(', ') || null
    const answer = await turn.onApproval(
      { title: title ?? `Claude wants to use ${displayName ?? tool}`, detail: describe(tool, input), always },
      signal,
    )
    if (answer !== 'allow' && answer !== 'always') return { behavior: 'deny', message: 'The user denied this.' }
    // Another place may have opened while the user was deciding.
    const refused = refusal(tool, input, turn.getPlace())
    if (refused !== null) return { behavior: 'deny', message: refused }
    if (answer === 'allow' || always === null) return { behavior: 'allow' }
    // Claude often suggests saving to the project's settings, which would reach other threads.
    const updatedPermissions = suggestions.map((update) => ({ ...update, destination: 'session' as const }))
    for (const update of updatedPermissions) turn.onPermission(JSON.stringify(update))
    return { behavior: 'allow', updatedPermissions }
  }
}

export function describe(tool: string, input: Record<string, unknown>): string {
  const lines = (sign: string, text: unknown) => String(text).replace(/^/gm, sign)
  const change = (edit: Record<string, unknown>) =>
    `${edit['replace_all'] ? '(every match)\n' : ''}${lines('- ', edit['old_string'])}\n${lines('+ ', edit['new_string'])}`
  if (tool === 'Bash' || tool === 'PowerShell') return String(input['command'])
  if (tool === 'Write') return `${input['file_path']}\n\n${input['content']}`
  if (tool === 'Edit') {
    return `${input['file_path']}\n\n${change(input)}`
  }
  if (tool.endsWith('__execute_luau')) return `${input['datamodel_type']}\n\n${input['code']}`
  if (tool === DELEGATE_TOOL) return `To ${[input['agent'], input['model']].filter(Boolean).join(', ')}\n\n${input['task']}`
  if (tool.endsWith('__run_script')) return String(input['code'])
  if (tool.endsWith('__multi_edit') && Array.isArray(input['edits'])) {
    return [[input['file_path'], input['className']].filter(Boolean).join(' '), ...input['edits'].map(change)].join('\n\n')
  }
  return JSON.stringify(input, null, 2)
}

export async function readTurn(
  messages: AsyncIterable<SDKMessage>,
  turn: Turn,
  getContext: () => Promise<number>,
): Promise<void> {
  for await (const message of messages) {
    if (message.type === 'system' && message.subtype === 'init') {
      turn.onSession(message.session_id)
    } else if (message.type === 'stream_event') {
      const { event, parent_tool_use_id } = message
      if (parent_tool_use_id === null && event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        turn.onDelta(event.delta.text)
      }
    } else if (message.type === 'assistant') {
      // Subagents have a parent. Errors come back in the result too.
      if (message.parent_tool_use_id !== null || message.error) continue
      for (const [index, block] of message.message.content.entries()) {
        if (block.type === 'text') turn.onText(block.text)
        else if (block.type === 'thinking' && block.thinking.trim()) turn.onStep(`${message.uuid} ${index}`, describeThought(block.thinking))
        else if (block.type === 'tool_use') turn.onStep(block.id, { ...describeCall(block.name, block.input as Record<string, unknown>, turn.folder), state: 'running' })
      }
    } else if (message.type === 'user') {
      const { content } = message.message
      if (message.parent_tool_use_id !== null || typeof content === 'string') continue
      for (const block of content) {
        if (block.type !== 'tool_result') continue
        const output = readOutput(block.content)?.replace(/^<tool_use_error>([^]*)<\/tool_use_error>$/, '$1') ?? null
        turn.onStep(block.tool_use_id, { state: block.is_error ? 'failed' : 'done', output })
      }
    } else if (message.type === 'result') {
      // Not worth failing or holding up a finished turn for.
      const late = new Promise<null>((resolve) => setTimeout(resolve, 3000, null))
      const context = await Promise.race([getContext().catch(() => null), late])
      // A turn that crashed says zero, whatever the session cost before.
      turn.onUsage(message.total_cost_usd || null, context === null ? null : Math.round(context))
      if (message.subtype !== 'success') throw new Error(message.errors.join('\n') || 'Claude stopped early.')
      if (message.is_error) throw new Error(message.result)
    }
  }
}

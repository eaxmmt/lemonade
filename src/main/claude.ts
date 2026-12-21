import { query, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import type { ModelSettings } from '../shared.ts'

/** One message to an agent, and what to do with what it says back. */
export interface Turn extends ModelSettings {
  folder: string
  message: string
  /** The session to carry on, or null to start one. */
  sessionId: string | null
  onSession: (sessionId: string) => void
  /** A piece of text that's still being written. */
  onDelta: (text: string) => void
  /** A finished piece of text. It repeats what `onDelta` already sent. */
  onText: (text: string) => void
}

/** Resolves when Claude is done, and rejects if the turn failed. */
export async function runTurn(turn: Turn): Promise<void> {
  const claude = findClaude()
  if (!claude) throw new Error("Claude Code isn't installed.")
  // Windows blames claude.exe when it's really the folder that's missing.
  mkdirSync(turn.folder, { recursive: true })

  const messages = query({
    prompt: turn.message,
    options: {
      pathToClaudeCodeExecutable: claude,
      cwd: turn.folder,
      model: turn.model,
      effort: turn.effort,
      ...(turn.sessionId && { resume: turn.sessionId }),
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      // Whatever needs approval is refused until Lemonade can ask.
      permissionMode: 'default',
      includePartialMessages: true,
    },
  })
  await readTurn(messages, turn)
}

export async function readTurn(messages: AsyncIterable<SDKMessage>, turn: Turn): Promise<void> {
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
      for (const block of message.message.content) if (block.type === 'text') turn.onText(block.text)
    } else if (message.type === 'result') {
      if (message.subtype !== 'success') throw new Error(message.errors.join('\n') || 'Claude stopped early.')
      if (message.is_error) throw new Error(message.result)
    }
  }
}

function findClaude(): string | undefined {
  const folders = (process.env['PATH'] ?? '').split(path.delimiter).filter(Boolean)
  // Its installer uses this folder, which may not be on PATH yet.
  folders.push(path.join(homedir(), '.local', 'bin'))
  return folders.map((folder) => path.join(folder, 'claude.exe')).find((file) => existsSync(file))
}

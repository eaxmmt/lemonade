import { spawn, type ChildProcess } from 'node:child_process'
import { homedir } from 'node:os'
import path from 'node:path'
import type { Agent } from '../shared.ts'
import { findProgram } from './processes.ts'

export const AGENT_NAMES: Record<Agent, string> = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity' }

const local = () => process.env['LOCALAPPDATA'] ?? path.join(homedir(), 'AppData', 'Local')

/**
 * Where Lemonade's threads keep their sessions. In the user's own folder, Antigravity would also start the MCP servers and hooks
 * set up there, and follow what's always allowed there. The sign-in is in Windows' credentials, so it's shared.
 */
export const ANTIGRAVITY_HOME = path.join(process.env['APPDATA'] ?? path.join(homedir(), 'AppData', 'Roaming'), 'lemonade', 'antigravity')

/** Each one's program, and the folder its installer uses, which may not be on PATH yet. */
const PROGRAMS: Record<Agent, () => [program: string, folder: string]> = {
  codex: () => ['codex.exe', path.join(local(), 'Programs', 'OpenAI', 'Codex', 'bin')],
  claude: () => ['claude.exe', path.join(homedir(), '.local', 'bin')],
  antigravity: () => ['agy.exe', path.join(local(), 'agy', 'bin')],
}

export function findAgent(agent: Agent): string | undefined {
  return findProgram(...PROGRAMS[agent]())
}

/** Null if it isn't installed. */
export function startAgent(agent: Agent, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): ChildProcess | null {
  const program = findAgent(agent)
  return program ? spawn(program, args, { windowsHide: true, ...options }) : null
}

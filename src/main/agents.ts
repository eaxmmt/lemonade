import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import type { Agent } from '../shared.ts'

export const AGENT_NAMES: Record<Agent, string> = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity' }

const local = () => process.env['LOCALAPPDATA'] ?? path.join(homedir(), 'AppData', 'Local')

/** Each one's program, and the folder its installer uses, which may not be on PATH yet. */
const PROGRAMS: Record<Agent, () => [program: string, folder: string]> = {
  codex: () => ['codex.exe', path.join(local(), 'Programs', 'OpenAI', 'Codex', 'bin')],
  claude: () => ['claude.exe', path.join(homedir(), '.local', 'bin')],
  antigravity: () => ['agy.exe', path.join(local(), 'agy', 'bin')],
}

export function findAgent(agent: Agent): string | undefined {
  const [program, folder] = PROGRAMS[agent]()
  const folders = (process.env['PATH'] ?? '').split(path.delimiter).filter(Boolean)
  return [...folders, folder].map((folder) => path.join(folder, program)).find((file) => existsSync(file))
}

/** Null if it isn't installed. */
export function startAgent(agent: Agent, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): ChildProcess | null {
  const program = findAgent(agent)
  return program ? spawn(program, args, { windowsHide: true, ...options }) : null
}

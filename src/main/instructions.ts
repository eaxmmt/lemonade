import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import type { Cli } from '../shared.ts'
import { foldersUpToCheckout } from './paths.ts'

/** The CLIs that can't read a project's instructions by themselves. Antigravity does. */
type Told = Exclude<Cli, 'antigravity'>

/** Where each CLI looks for a project's instructions. Codex takes only the first it finds in a folder. */
const FILES: Record<Told, string[]> = {
  claude: ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'],
  codex: ['AGENTS.override.md', 'AGENTS.md'],
}

/** Longer ones are cut, so they can't fill the context. */
const MAX_LENGTH = 40_000

/**
 * What a project tells agents, from the top of its Git checkout down to the folder, or null if it says nothing.
 * The CLIs would only read these along with the project's settings, which can run commands without asking.
 */
export function readInstructions(cli: Told, folder: string): string | null {
  const found = foldersUpToCheckout(folder).flatMap((folder) => {
    const files = FILES[cli].map((name) => path.join(folder, name)).flatMap((file) => {
      const text = read(file)
      return text ? [`# ${file}\n\n${text}`] : []
    })
    return cli === 'codex' ? files.slice(0, 1) : files
  })
  if (found.length === 0) return null
  return `The project's own instructions follow. Where a line names a file with @, read that file too.\n\n${found.join('\n\n').slice(0, MAX_LENGTH).toWellFormed()}`
}

/** What the user tells Antigravity in every project, which it only reads from their own folder. */
export function readGlobalInstructions(home = path.join(homedir(), '.gemini')): string | null {
  const found = [['GEMINI.md'], ['AGENTS.md'], ['config', 'AGENTS.md']].flatMap((file) => read(path.join(home, ...file)) || [])
  return found.length > 0 ? `The user's own instructions follow.\n\n${found.join('\n\n').slice(0, MAX_LENGTH).toWellFormed()}` : null
}

function read(file: string): string {
  try {
    return readFileSync(file, 'utf8').trim()
  } catch {
    return ''
  }
}

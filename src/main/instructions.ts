import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Cli } from '../shared.ts'

/** Where each CLI looks for a project's instructions. Codex takes only the first it finds in a folder. */
const FILES: Record<Cli, string[]> = {
  claude: ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'],
  codex: ['AGENTS.override.md', 'AGENTS.md'],
}

/** Longer ones are cut, so they can't fill the context. */
const MAX_LENGTH = 40_000

/**
 * What a project tells agents, from the top of its Git checkout down to the folder, or null if it says nothing.
 * The CLIs would only read these along with the project's settings, which can run commands without asking.
 */
export function readInstructions(cli: Cli, folder: string): string | null {
  const folders = [folder]
  while (!existsSync(path.join(folders[0]!, '.git')) && path.dirname(folders[0]!) !== folders[0]) folders.unshift(path.dirname(folders[0]!))
  // It isn't in a checkout, so what's above isn't part of the project.
  if (!existsSync(path.join(folders[0]!, '.git'))) folders.splice(0, folders.length - 1)

  const found = folders.flatMap((folder) => {
    const files = FILES[cli].map((name) => path.join(folder, name)).flatMap((file) => {
      const text = read(file)
      return text ? [`# ${file}\n\n${text}`] : []
    })
    return cli === 'codex' ? files.slice(0, 1) : files
  })
  if (found.length === 0) return null
  return `The project's own instructions follow. Where a line names a file with @, read that file too.\n\n${found.join('\n\n').slice(0, MAX_LENGTH)}`
}

function read(file: string): string {
  try {
    return readFileSync(file, 'utf8').trim()
  } catch {
    return ''
  }
}

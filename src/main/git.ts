import { execFile } from 'node:child_process'
import { findProgram } from './processes.ts'

/** The folder's current branch, or null if it isn't on one or Git can't say. */
export function getBranch(folder: string): Promise<string | null> {
  const git = findProgram('git.exe')
  if (!git) return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile(git, ['-C', folder, 'branch', '--show-current'], { windowsHide: true }, (error, stdout) =>
      resolve(error ? null : stdout.trim() || null),
    )
  })
}

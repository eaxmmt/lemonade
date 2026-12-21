import { execFile } from 'node:child_process'

/** The folder's current branch, or null if it isn't on one or Git can't say. */
export function getBranch(folder: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('git', ['branch', '--show-current'], { cwd: folder, windowsHide: true }, (error, stdout) =>
      resolve(error ? null : stdout.trim() || null),
    )
  })
}

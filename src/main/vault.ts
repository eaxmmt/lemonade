import { lstat, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { isInside } from './paths.ts'

/** Only the native picker can grant access to a folder. */
export function createVault(settings: string, pick: () => Promise<string | null>) {
  async function folder() {
    try {
      return await readFile(settings, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''
      throw error
    }
  }

  return {
    async listVault(choose: boolean) {
      const selected = choose ? await pick() : null
      const root = selected ? await realpath(selected) : await folder()
      if (!root) return null
      const files: string[] = []
      async function visit(relative: string) {
        for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
          if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
          const file = relative + entry.name
          if (entry.isDirectory()) await visit(file + '/')
          else if (entry.isFile() && /\.md$/i.test(file)) files.push(file)
        }
      }
      await visit('')
      if (selected) await writeFile(settings, root)
      return { root, files: files.sort((a, b) => a.localeCompare(b)) }
    },

    async readNote(root: string, file: string) {
      if (!root || root !== await folder() || !/\.md$/i.test(file) ||
          file.split('/').some(part => !part || part.startsWith('.') || /[\\:]/.test(part)) ||
          !isInside(root, file)) throw new Error('Choose a note in the current vault.')
      const full = path.join(root, file)
      const info = await lstat(full)
      if (!info.isFile()) throw new Error('This note is unavailable.')
      if (info.size > 1024 * 1024) throw new Error('This note exceeds the 1 MB viewer limit.')
      return readFile(full, 'utf8')
    },
  }
}

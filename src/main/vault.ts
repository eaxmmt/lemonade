import { lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { isInside } from './paths.ts'

/** Only the native picker can grant access to a folder. */
export function createVault(settings: string, pick: () => Promise<string | null>, capture: () => Promise<Buffer>) {
  async function folder() {
    try {
      return await readFile(settings, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''
      throw error
    }
  }

  async function screenshotFolder(root: string, create = false) {
    if (!root || root !== await folder() || !isInside(root, 'Screenshots')) {
      throw new Error('Screenshots must be inside the current vault.')
    }
    const dir = path.join(root, 'Screenshots')
    if (create) await mkdir(dir).catch(error => {
      if (error.code !== 'EEXIST') throw error
    })
    if (!(await lstat(dir)).isDirectory()) throw new Error('Screenshots must be a regular folder.')
    return dir
  }

  const screenshot = /^Screenshots\/[^.\\/:][^\\/:]*\.[pP][nN][gG]$/
  const maxBytes = 64 * 1024 * 1024
  return {
    async takeScreenshot(root: string) {
      await screenshotFolder(root, true)
      const data = await capture()
      if (data.length > maxBytes) throw new Error('Screenshot exceeds the 64 MB limit.')
      const dir = await screenshotFolder(root)
      const name = new Date().toISOString().replaceAll(':', '-') + '.png'
      await writeFile(path.join(dir, name), data, { flag: 'wx' })
      return { file: 'Screenshots/' + name, data: new Uint8Array(data) }
    },

    async readScreenshot(root: string, file: string) {
      if (!screenshot.test(file)) throw new Error('Choose a screenshot in the current vault.')
      const full = path.join(await screenshotFolder(root), path.basename(file))
      const info = await lstat(full)
      if (!info.isFile() || info.size > maxBytes) throw new Error('Choose a PNG up to 64 MB.')
      return new Uint8Array(await readFile(full))
    },

    async listVault(choose: boolean) {
      const selected = choose ? await pick() : null
      const root = selected ? await realpath(selected) : await folder()
      if (!root) return null
      const files: string[] = []
      const screenshots: string[] = []
      async function visit(relative: string) {
        for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
          if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
          const file = relative + entry.name
          if (entry.isDirectory()) await visit(file + '/')
          else if (entry.isFile() && /\.md$/i.test(file)) files.push(file)
          else if (entry.isFile() && screenshot.test(file)) screenshots.push(file)
        }
      }
      await visit('')
      if (selected) await writeFile(settings, root)
      return { root, screenshots: screenshots.sort().reverse(), files: files.sort((a, b) => a.localeCompare(b)) }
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

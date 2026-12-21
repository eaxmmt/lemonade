import { app, shell } from 'electron'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { inspectFile } from './fileKinds.ts'

/** Editors that open files from links like vscode://file/C:/obby/a.luau:12. */
const EDITORS = ['vscode', 'cursor', 'windsurf', 'zed']

/** Opens a file an agent linked to. It's never run, whatever it is. */
export async function openFile(folder: string, file: string, line: number | null): Promise<void> {
  const { full, kind } = await inspectFile(folder, file)
  if (kind === 'text') {
    const editor = EDITORS.find((scheme) => app.getApplicationNameForProtocol(`${scheme}://`) !== '')
    if (!editor) return openNotepad(full)
    return shell.openExternal(`${editor}://file${pathToFileURL(full).pathname}${line === null ? '' : `:${line}`}`)
  }
  // It answers with what went wrong, as when no app opens that kind of file.
  if (kind === 'other' || (await shell.openPath(full)) !== '') shell.showItemInFolder(full)
}

function openNotepad(file: string): Promise<void> {
  const notepad = path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'notepad.exe')
  return new Promise((resolve, reject) => {
    const child = spawn(notepad, [file], { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'

/** Whether a folder is there. False if its drive isn't. */
export function isFolder(folder: string): boolean {
  try {
    return statSync(folder).isDirectory()
  } catch {
    return false
  }
}

/** Files that can make Git, agents, editors or GitHub run something, or that tell agents what to do. A colon starts a stream, which can be the folder itself. */
const RUNS_THINGS = /(^|[\\/])(\.(git|github|codex|claude|agents?|gemini|vscode|cursor|windsurf|zed|idea|devcontainer|husky)[. ]*([\\/:]|$)|\.mcp\.json|\.devcontainer\.json|\.envrc|\.(cursor|windsurf)rules|(claude|agents|gemini)(\.\w+)?\.md)/i

/**
 * Whether edits to a file can be allowed without asking each time: it's in the folder, and isn't one of those.
 * Links and short names such as GIT~1 count as what they stand for.
 */
export function isPlainFile(folder: string, file: string): boolean {
  const full = path.resolve(folder, file)
  return isInside(folder, full) && !RUNS_THINGS.test(full) && !RUNS_THINGS.test(findReal(full) ?? '')
}

/** From the top of a folder's Git checkout down to it. Only the folder itself if it isn't in one, because what's above isn't part of the project. */
export function foldersUpToCheckout(folder: string): string[] {
  const folders = [folder]
  while (!existsSync(path.join(folders[0]!, '.git')) && path.dirname(folders[0]!) !== folders[0]) folders.unshift(path.dirname(folders[0]!))
  return existsSync(path.join(folders[0]!, '.git')) ? folders : [folder]
}

/** Whether a file is in a folder, even one that doesn't exist yet. Links count as where they lead. */
export function isInside(folder: string, file: string): boolean {
  const full = path.resolve(folder, file)
  // Only looks at the disk if the names fit, because even looking at a network path would send its server this PC's sign-in.
  if (!contains(folder, full)) return false
  const [realFolder, realFile] = [findReal(folder), findReal(full)]
  return realFolder !== null && realFile !== null && contains(realFolder, realFile)
}

function contains(folder: string, file: string): boolean {
  const relative = path.relative(folder, file)
  return !path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..'
}

/** Follows the links in the part of a path that exists. Null if a link leads nowhere. */
function findReal(file: string): string | null {
  try {
    return realpathSync.native(file)
  } catch {
    if (lstatSync(file, { throwIfNoEntry: false })) return null
    const parent = path.dirname(file)
    if (parent === file) return file
    const real = findReal(parent)
    return real && path.join(real, path.basename(file))
  }
}

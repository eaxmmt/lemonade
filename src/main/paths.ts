import { lstatSync, realpathSync } from 'node:fs'
import path from 'node:path'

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

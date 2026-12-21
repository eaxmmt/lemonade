import { open, stat } from 'node:fs/promises'
import path from 'node:path'

/** Files whose own app only shows them. Any other kind might run when it's opened. */
const SAFE = new Set(
  '.png .jpg .jpeg .gif .webp .bmp .pdf .mp3 .ogg .wav .mp4 .rbxl .rbxlx .rbxm .rbxmx .blend'.split(' '),
)

/** Finds a file, from the group's folder unless it's a full path, and says how it can be opened. */
export async function inspectFile(folder: string, file: string): Promise<{ full: string; kind: 'app' | 'text' | 'other' }> {
  // Even looking at a network path would send its server this PC's sign-in.
  if (/^[\\/]{2}/.test(file)) throw new Error("Links to network files aren't opened.")
  const full = path.resolve(folder, file)
  const found = await stat(full).catch(() => null)
  if (!found) throw new Error(`${full} doesn't exist.`)
  if (found.isDirectory() || SAFE.has(path.extname(full).toLowerCase())) return { full, kind: 'app' }
  return { full, kind: (await isText(full)) ? 'text' : 'other' }
}

/** Like Git, takes a file as text unless there's a zero near its start. */
async function isText(file: string): Promise<boolean> {
  const handle = await open(file)
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(8000), 0, 8000, 0)
    return !buffer.subarray(0, bytesRead).includes(0)
  } finally {
    await handle.close()
  }
}

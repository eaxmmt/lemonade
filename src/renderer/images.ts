import type { Image } from '../shared.ts'

// Claude takes these formats, and shrinks anything bigger than this itself.
const FORMATS = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const MAX_SIDE = 2000
const MAX_BYTES = 1_500_000

/** Reads an image, converting or shrinking it if an agent might refuse it as it is. */
export async function readImage(file: File): Promise<Image> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`${file.name} can't be read as an image.`)
  })
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  let image: Blob = file
  if (scale < 1 || file.size > MAX_BYTES || !FORMATS.includes(file.type)) {
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(bitmap.width * scale)),
      Math.max(1, Math.round(bitmap.height * scale)),
    )
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    image = await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 })
  }
  bitmap.close()
  return { type: image.type, data: new Uint8Array(await image.arrayBuffer()) }
}

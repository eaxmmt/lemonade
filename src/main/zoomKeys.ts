/** Each step is about 10%. Further out, the Windows buttons would cover the panel's tabs. */
const STEP = 0.5
const MIN = -1.5
const MAX = 3

export interface Key {
  type: string
  key: string
  control: boolean
  alt: boolean
  meta: boolean
}

/** The zoom level a key asks for, or null if it isn't about zoom. Plus counts without Shift too, as in browsers. */
export function zoomFor({ type, key, control, alt, meta }: Key, level: number): number | null {
  // AltGr counts as Ctrl and Alt, and types characters.
  if (type !== 'keyDown' || !control || alt || meta) return null
  if (key === '0') return 0
  if (key === '+' || key === '=') return Math.min(MAX, level + STEP)
  if (key === '-' || key === '_') return Math.max(MIN, level - STEP)
  return null
}

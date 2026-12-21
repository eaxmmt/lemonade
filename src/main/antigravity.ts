import type { TokenSplit } from '../shared.ts'

/** Antigravity logs in Protocol Buffers without publishing their fields, so these were found by looking. */
type Fields = Map<number, (number | Uint8Array)[]>

/** Null if it isn't a message. */
export function parseFields(bytes: Uint8Array): Fields | null {
  const fields: Fields = new Map()
  let at = 0
  function varint(): number | null {
    let value = 0
    for (let shift = 0; shift < 64; shift += 7) {
      const byte = bytes[at++]
      if (byte === undefined) return null
      value += (byte & 127) * 2 ** shift
      if (byte < 128) return value
    }
    return null
  }
  while (at < bytes.length) {
    const tag = varint()
    if (tag === null) return null
    const kind = tag % 8
    let value: number | Uint8Array | null
    if (kind === 0) value = varint()
    else {
      const length = kind === 1 ? 8 : kind === 5 ? 4 : kind === 2 ? varint() : null
      if (length === null || at + length > bytes.length) return null
      value = bytes.subarray(at, (at += length))
    }
    if (value === null) return null
    const field = Math.floor(tag / 8)
    const known = fields.get(field)
    if (known) known.push(value)
    else fields.set(field, [value])
  }
  return fields
}

const number = (fields: Fields, field: number) => fields.get(field)?.find((value) => typeof value === 'number')
const bytes = (fields: Fields, field: number) => fields.get(field)?.find((value) => typeof value !== 'number')

function message(fields: Fields, field: number): Fields | null {
  const value = bytes(fields, field)
  return value ? parseFields(value) : null
}

/** The first of the fields that has text. */
function text(fields: Fields, ...candidates: number[]): string | undefined {
  return candidates.map((field) => new TextDecoder().decode(bytes(fields, field)).trim()).find(Boolean)
}

/** Which model an ID means in this session. */
export function readGeneration(data: Uint8Array): { id: number; name: string } | null {
  const outer = parseFields(data)
  const generation = outer && message(outer, 1)
  const id = generation && number(generation, 3)
  const name = generation && text(generation, 19, 21)
  return id != null && name ? { id, name } : null
}

interface Used {
  /** Null if the request has none. */
  id: string | null
  at: number
  modelId: number
  tokens: TokenSplit
}

/** The requests that one step took, counting those that were tried again. */
export function readStep(metadata: Uint8Array): Used[] {
  const step = parseFields(metadata)
  if (!step) return []
  const seconds = [8, 1].map((field) => message(step, field)).map((time) => time && number(time, 1)).find((time) => time != null)
  if (seconds == null) return []
  const retries = (step.get(28) ?? []).map((retry) => (typeof retry === 'number' ? null : parseFields(retry)))
  const requests = [message(step, 9), ...retries.map((retry) => retry && message(retry, 2))]
  return requests.flatMap((usage) => {
    if (!usage) return []
    const count = (field: number) => number(usage, field) ?? 0
    const tokens = { input: count(2), cacheRead: count(5), cacheWrite: count(4), output: Math.max(count(3), count(9) + count(10)) }
    if (Object.values(tokens).every((amount) => amount === 0)) return []
    return [{ id: text(usage, 11, 12, 7) ?? null, at: seconds * 1000, modelId: count(1), tokens }]
  })
}

/** Such as "gemini-4-neon" for "Gemini 4 Neon (High)", because effort isn't part of the model. */
export function toModel(name: string): string {
  const id = name.toLowerCase().replaceAll(' ', '-').replace(/[()]/g, '')
  return id.replace(/(-(low|medium|high|xhigh|control|tiered|thinking|agent))+$/, '')
}

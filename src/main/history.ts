import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { TOKEN_KINDS, type ByKind, type History } from '../shared.ts'

const HOUR = 60 * 60_000

/** Dollars for a million tokens of input, output and cache reads. From Anthropic's price list, November 2026. */
const PRICES: Record<string, [input: number, output: number, cacheRead: number]> = {
  'claude-fable-5-2': [8, 40, 0.2],
  'claude-fable-5-1': [10, 50, 0.25],
  'claude-fable-5': [10, 50, 1],
  'claude-opus-5-5': [4, 20, 0.2],
  'claude-opus-5': [5, 25, 0.5],
  'claude-opus-4-8': [5, 25, 0.5],
  'claude-opus-4-7': [5, 25, 0.5],
  'claude-opus-4-6': [5, 25, 0.5],
  'claude-sonnet-5-5': [2, 10, 0.1],
  'claude-sonnet-5': [2, 10, 0.2],
  'claude-sonnet-4-6': [3, 15, 0.3],
  'claude-haiku-5-5': [0.1, 0.5, 0.01],
  'claude-haiku-4-5': [1, 5, 0.1],
}

interface Reply {
  id: string
  session: string
  at: number
  model: string
  tokens: ByKind
  cost: ByKind | null
  saved: number
}

/** Reads one line of a Claude Code session log. Null if it isn't a reply. */
export function readReply(line: string): Reply | null {
  // Most of a log is messages and files, which are slow to parse.
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return null
  let entry
  try {
    entry = JSON.parse(line)
  } catch {
    // Still being written.
    return null
  }
  const usage = entry.message?.usage
  if (entry.type !== 'assistant' || !usage || !entry.message.model?.startsWith('claude-')) return null
  const model: string = entry.message.model.replace(/(-\d{8}|\[1m\])$/, '')
  const thinking = usage.output_tokens_details?.thinking_tokens ?? 0
  const tokens: ByKind = {
    input: usage.input_tokens ?? 0,
    cacheRead: usage.cache_read_input_tokens ?? 0,
    cacheWrite: usage.cache_creation_input_tokens ?? 0,
    thinking,
    output: (usage.output_tokens ?? 0) - thinking,
  }
  const reply = { id: entry.message.id, session: entry.sessionId, at: Date.parse(entry.timestamp), model, tokens }
  const prices = PRICES[model]
  if (!prices) return { ...reply, cost: null, saved: 0 }

  const long = model === 'claude-haiku-5-5' && tokens.input + tokens.cacheRead + tokens.cacheWrite > 100_000
  const scale = ((usage.speed === 'fast' ? 2 : 1) * (long ? 5 : 1)) / 1_000_000
  const [input, output, cacheRead] = prices.map((price) => price * scale) as [number, number, number]
  // Writes cost more the longer they're kept.
  const hourLong = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0
  return {
    ...reply,
    cost: {
      input: tokens.input * input,
      cacheRead: tokens.cacheRead * cacheRead,
      cacheWrite: (hourLong * 2 + (tokens.cacheWrite - hourLong) * 1.25) * input,
      thinking: tokens.thinking * output,
      output: tokens.output * output,
    },
    saved: tokens.cacheRead * (input - cacheRead),
  }
}

const add = (a: ByKind, b: ByKind) =>
  Object.fromEntries(TOKEN_KINDS.map((kind) => [kind, a[kind] + b[kind]])) as ByKind
const sum = (amounts: ByKind) => TOKEN_KINDS.reduce((total, kind) => total + amounts[kind], 0)

export function summarize(replies: Iterable<Reply>, now: number): History {
  const thisHour = new Date(now).setMinutes(0, 0, 0)
  const hours = Array.from({ length: 24 }, (_, index) => ({ start: thisHour - (23 - index) * HOUR, tokens: 0, cost: 0 }))
  // A reply is logged once for each of its parts, and again in sessions that branch off.
  const unique = new Map<string, Reply>()
  for (const reply of replies) {
    const known = unique.get(reply.id)
    if (!known || sum(reply.tokens) > sum(known.tokens)) unique.set(reply.id, reply)
  }
  const sessions = new Set<string>()
  const models = new Map<string, History['models'][number]>()
  let saved = 0
  for (const { session, at, model, tokens, cost, saved: savedNow } of unique.values()) {
    const hour = hours[Math.floor((at - hours[0]!.start) / HOUR)]
    if (!hour) continue
    hour.tokens += sum(tokens)
    hour.cost += cost ? sum(cost) : 0
    sessions.add(session)
    saved += savedNow
    const total = models.get(model)
    models.set(model, {
      model,
      tokens: total ? add(total.tokens, tokens) : tokens,
      cost: total?.cost && cost ? add(total.cost, cost) : cost,
    })
  }
  return { sessions: sessions.size, models: [...models.values()], hours, saved }
}

/** Logs can be many megabytes, so this reads them through one buffer and only makes text of the lines that matter. */
export async function readLog(file: string, bufferSize = 64 * 1024): Promise<Reply[]> {
  const replies: Reply[] = []
  const read = (line: Buffer) => {
    const reply = line.includes('"usage"') ? readReply(line.toString()) : null
    if (reply) replies.push(reply)
  }
  const log = await open(file)
  try {
    let buffer = Buffer.alloc(bufferSize)
    /** How much of the buffer is the start of a line that isn't all there yet. */
    let kept = 0
    for (;;) {
      const { bytesRead } = await log.read(buffer, kept, buffer.length - kept)
      const filled = buffer.subarray(0, kept + bytesRead)
      let start = 0
      for (let end; (end = filled.indexOf('\n', start)) !== -1; start = end + 1) read(filled.subarray(start, end))
      if (bytesRead === 0) {
        read(filled.subarray(start))
        return replies
      }
      kept = filled.length - start
      buffer.copyWithin(0, start, filled.length)
      if (kept === buffer.length) buffer = Buffer.concat([buffer], buffer.length * 2)
    }
  } finally {
    await log.close()
  }
}

/** Reads the logs Claude Code keeps of its own sessions. */
export function createHistory(root = path.join(process.env['CLAUDE_CONFIG_DIR'] ?? path.join(homedir(), '.claude'), 'projects')) {
  /** The replies in each log, until it changes. */
  let logs = new Map<string, { changed: number; replies: Reply[] }>()

  return async (): Promise<History> => {
    const now = Date.now()
    const files = await readdir(root, { recursive: true }).catch(() => [])
    const next: typeof logs = new Map()
    for (const file of files) {
      if (!file.endsWith('.jsonl')) continue
      try {
        const { mtimeMs: changed } = await stat(path.join(root, file))
        if (changed < now - 24 * HOUR) continue
        const known = logs.get(file)
        if (known?.changed === changed) next.set(file, known)
        else next.set(file, { changed, replies: await readLog(path.join(root, file)) })
      } catch {
        // Claude Code deletes old logs.
      }
    }
    logs = next
    return summarize([...logs.values()].flatMap(({ replies }) => replies), now)
  }
}

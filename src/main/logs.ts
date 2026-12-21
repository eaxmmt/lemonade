import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { zstdDecompressSync } from 'node:zlib'
import type { Agent, TokenSplit } from '../shared.ts'
import { ANTIGRAVITY_HOME } from './agents.ts'
import { readGeneration, readStep, toModel } from './antigravity.ts'

/** One request an agent made to its model. */
export interface Request {
  /** The same request can be logged more than once, but always with the same key. */
  key: string
  session: string
  at: number
  model: string
  tokens: TokenSplit
  /** How much of what was written to the cache is kept for an hour. */
  hourLong: number
  fast: boolean
}

export interface Log {
  agent: Agent
  file: string
}

/** Every log the agents keep of their own sessions on this PC that changed since a time. */
export function findLogs(since: number): Log[] {
  const home = homedir()
  const local = process.env['LOCALAPPDATA'] ?? path.join(home, 'AppData', 'Local')
  const codex = process.env['CODEX_HOME'] ?? path.join(home, '.codex')
  const t3 = path.join(home, '.t3', 'userdata', 'providers', 'antigravity')
  const folders: [Agent, string][] = [
    ['claude', path.join(process.env['CLAUDE_CONFIG_DIR'] ?? path.join(home, '.claude'), 'projects')],
    ['codex', path.join(codex, 'sessions')],
    ['codex', path.join(codex, 'archived_sessions')],
    // Apps that run Antigravity give it folders of their own.
    ['antigravity', path.join(home, '.gemini', 'antigravity', 'conversations')],
    ['antigravity', path.join(home, '.gemini', 'antigravity-cli', 'conversations')],
    ['antigravity', path.join(ANTIGRAVITY_HOME, 'antigravity-cli', 'conversations')],
    ['antigravity', path.join(local, 'Glade', 'antigravity', 'antigravity-cli', 'conversations')],
    ...list(t3).map((profile): [Agent, string] => ['antigravity', path.join(t3, profile, 'antigravity-acp', 'conversations')]),
  ]
  return folders.flatMap(([agent, folder]) =>
    list(folder, true)
      .filter((name) => (agent === 'antigravity' ? /\.db$/ : /\.(jsonl|zst)$/).test(name))
      .map((name) => ({ agent, file: path.join(folder, name) }))
      // SQLite puts new rows in a second file first.
      .filter(({ file }) => Math.max(changedAt(file), changedAt(`${file}-wal`)) >= since),
  )
}

function list(folder: string, recursive = false): string[] {
  try {
    return readdirSync(folder, { recursive, encoding: 'utf8' })
  } catch {
    return []
  }
}

function changedAt(file: string): number {
  return statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0
}

export function readLog({ agent, file }: Log): Request[] {
  if (agent === 'antigravity') return readAntigravity(file)
  const data = readFileSync(file)
  const text = file.endsWith('.zst') ? zstdDecompressSync(data) : data
  return agent === 'claude' ? readClaude(text) : readCodex(text)
}

/** Most of a log is messages and files, which are slow to parse, so this only parses lines with one of the markers. */
function* parseLines(log: Buffer, markers: string[]): Generator<any> {
  for (let start = 0, end; start < log.length; start = end + 1) {
    end = log.indexOf('\n', start)
    if (end === -1) end = log.length
    const line = log.subarray(start, end)
    if (!markers.some((marker) => line.includes(marker))) continue
    let record: unknown
    try {
      record = JSON.parse(line.toString())
    } catch {
      // Still being written.
    }
    if (record) yield record
  }
}

/** One odd record shouldn't spoil the totals. */
const isSound = ({ model, at, tokens, hourLong }: Request) =>
  typeof model === 'string' && [at, hourLong, ...Object.values(tokens)].every((amount) => Number.isFinite(amount) && amount >= 0)

export function readClaude(log: Buffer): Request[] {
  const requests: Request[] = []
  for (const { type, timestamp, requestId, sessionId, message } of parseLines(log, ['"usage":'])) {
    if (type !== 'assistant' || !message?.usage || typeof message.model !== 'string' || message.model === '<synthetic>') continue
    const add = (model: string, usage: any, part: number) =>
      requests.push({
        key: `${message.id}/${requestId}/${part}`,
        session: sessionId,
        at: Date.parse(timestamp),
        model: String(model).replace(/\[.*$/, '').replace(/-\d{8}$/, ''),
        tokens: {
          input: usage.input_tokens ?? 0,
          cacheRead: usage.cache_read_input_tokens ?? 0,
          cacheWrite: usage.cache_creation_input_tokens ?? 0,
          output: usage.output_tokens ?? 0,
        },
        hourLong: usage.cache_creation?.ephemeral_1h_input_tokens ?? 0,
        fast: message.usage.speed === 'fast',
      })
    add(message.model, message.usage, 0)
    // Advice from another model is only counted here.
    const { iterations } = message.usage
    for (const [index, extra] of (Array.isArray(iterations) ? iterations : []).entries()) {
      if (extra?.type === 'advisor_message') add(extra.model, extra, index + 1)
    }
  }
  return requests.filter(isSound)
}

const CODEX_MARKERS = ['"token_count"', '"token_usage_record"', '"turn_context"', '"thread_settings_applied"', '"session_meta"']

export function readCodex(log: Buffer): Request[] {
  const requests: Request[] = []
  let session: string | undefined
  let model = ''
  let fast = false
  /** Newer versions log each request by itself, as well as the running totals. */
  let itemized = false
  let total = ''

  function add(timestamp: string, key: string, usage: any): void {
    if (!model) return
    const cacheRead = usage.cached_input_tokens ?? 0
    const cacheWrite = usage.cache_write_input_tokens ?? 0
    const input = Math.max(0, usage.input_tokens - cacheRead - cacheWrite)
    const tokens = { input, cacheRead, cacheWrite, output: usage.output_tokens }
    requests.push({ key, session: session ?? '', at: Date.parse(timestamp), model, tokens, hourLong: 0, fast })
  }

  for (const { type, timestamp, payload } of parseLines(log, CODEX_MARKERS)) {
    if (!payload) continue
    if (type === 'session_meta') session ??= payload.id
    else if (type === 'turn_context') {
      itemized = false
      model = payload.model ?? ''
    } else if (type === 'token_usage_record') {
      if (!payload.usage || !payload.response_id) continue
      itemized = true
      add(timestamp, payload.response_id, payload.usage)
    } else if (payload.type === 'thread_settings_applied') {
      fast = ['fast', 'priority'].includes(payload.thread_settings?.service_tier)
    } else if (payload.type === 'token_count' && payload.info) {
      const next = JSON.stringify(payload.info.total_token_usage ?? null)
      const repeated = next === total
      total = next
      if (!itemized && !repeated && payload.info.last_token_usage) add(timestamp, `${total}/${model}`, payload.info.last_token_usage)
    }
  }
  return requests.filter(isSound)
}

function readAntigravity(file: string): Request[] {
  const session = path.basename(file, '.db')
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const models = new Map<number, string>()
    for (const { data } of db.prepare('SELECT data FROM gen_metadata ORDER BY idx').iterate()) {
      const generation = readGeneration(data as Uint8Array)
      if (generation) models.set(generation.id, toModel(generation.name))
    }
    const steps = db.prepare('SELECT metadata FROM steps WHERE metadata IS NOT NULL ORDER BY idx').all()
    return steps.flatMap(({ metadata }, index) =>
      readStep(metadata as Uint8Array).map(({ id, at, modelId, tokens }, part) => ({
        key: id ?? `${session}/${index}/${part}`,
        session,
        at,
        model: models.get(modelId) ?? 'unknown',
        tokens,
        hourLong: 0,
        fast: false,
      })),
    )
  } finally {
    db.close()
  }
}

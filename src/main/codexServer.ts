import type { ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { startAgent } from './agents.ts'
import { stop } from './processes.ts'

/** How long Codex gets to save its session once it's told to end. */
const END_TIME = 5000

interface Options {
  cwd: string
  onNotice?: (method: string, params: any) => void
  /** Answers something Codex asks. The signal aborts if the answer stops mattering. */
  onRequest?: (method: string, params: any, signal: AbortSignal) => Promise<object>
}

export type CodexServer = ReturnType<typeof openCodex>

/** Starts Codex's app-server, which speaks JSON-RPC a line at a time. Close it when done. */
export function openCodex({ cwd, onNotice, onRequest }: Options, start: (cwd: string) => ChildProcess | null = (cwd) => startAgent('codex', ['app-server'], { cwd })) {
  const child = start(cwd)
  if (!child) throw new Error("Codex isn't installed.")
  let lastId = 0
  const waiting = new Map<number, { resolve: (result: any) => void; reject: (error: Error) => void }>()
  /** What Codex is waiting for, by its own IDs. */
  const asked = new Map<number | string, AbortController>()
  let ended: Error | undefined
  let fail!: (error: Error) => void
  const failed = new Promise<never>((_resolve, reject) => (fail = reject))
  // Not everyone waits for this.
  failed.catch(() => {})

  function end(error: Error): void {
    if (ended) return
    ended = error
    fail(error)
    for (const { reject } of waiting.values()) reject(error)
    for (const controller of asked.values()) controller.abort()
  }
  child.on('error', end)
  child.on('close', () => end(new Error('Codex stopped unexpectedly.')))
  child.stdin!.on('error', end)
  // Left alone, a full pipe would stop it.
  child.stderr?.resume()

  const send = (message: object) => child.stdin!.write(`${JSON.stringify(message)}\n`)

  async function answer(id: number | string, method: string, params: any): Promise<void> {
    const controller = new AbortController()
    asked.set(id, controller)
    try {
      if (!onRequest) throw new Error("Lemonade doesn't answer this.")
      const result = await onRequest(method, params, controller.signal)
      if (!ended) send({ id, result })
    } catch (error) {
      if (!ended) send({ id, error: { code: -32603, message: String(error) } })
    } finally {
      asked.delete(id)
    }
  }

  const stopNow = (error: Error): void => {
    end(error)
    stop(child)
  }

  function notice(method: string, params: any): void {
    if (method === 'serverRequest/resolved') asked.get(params?.requestId)?.abort()
    try {
      onNotice?.(method, params)
    } catch (error) {
      // Nothing else would catch it here. Going on could lose what Codex said.
      stopNow(error instanceof Error ? error : new Error(String(error)))
    }
  }

  createInterface(child.stdout!).on('line', (line) => {
    // More can arrive after the turn is over, when nothing is left to take it.
    if (ended) return
    const { id, method, params, result, error } = parse(line)
    if (method !== undefined) {
      if (id !== undefined) void answer(id, method, params)
      else notice(method, params)
      return
    }
    const request = waiting.get(id)
    waiting.delete(id)
    if (error) request?.reject(new Error(error.message))
    else request?.resolve(result)
  })

  function request(method: string, params: object = {}): Promise<any> {
    if (ended) return Promise.reject(ended)
    return new Promise((resolve, reject) => {
      waiting.set(++lastId, { resolve, reject })
      send({ id: lastId, method, params })
    })
  }

  const ready = request('initialize', {
    clientInfo: { name: 'lemonade', title: 'Lemonade', version: '0.1.0' },
    capabilities: { experimentalApi: true, requestAttestation: false },
  }).then(() => send({ method: 'initialized' }))
  ready.catch(() => {})

  return {
    async request(method: string, params?: object): Promise<any> {
      await ready
      return request(method, params)
    },
    /** Rejects when Codex ends, and never resolves. */
    failed,
    /** Lets Codex end by itself, or ends it if it doesn't. */
    close(): void {
      end(new Error('Codex was closed.'))
      child.stdin!.end()
      const timer = setTimeout(() => stop(child), END_TIME)
      child.once('close', () => clearTimeout(timer))
    },
    /** Ends Codex now, failing whatever still waits with an error. */
    stop: stopNow,
  }
}

function parse(line: string): any {
  try {
    return JSON.parse(line) ?? {}
  } catch {
    return {}
  }
}

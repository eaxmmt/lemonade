import type { ChildProcess } from 'node:child_process'
import { endInput, onLines, REST_TIME, stop } from './processes.ts'

interface Options {
  /** Whose process it is, for errors. */
  name: string
  onNotice?: (method: string, params: any) => void
  /** Answers something the process asks. The signal aborts if the answer stops mattering. */
  onRequest?: (method: string, params: any, signal: AbortSignal) => Promise<object>
}

/** Speaks JSON-RPC with a process, a line at a time. Close it when done. */
export function openRpc(child: ChildProcess, { name, onNotice, onRequest }: Options) {
  let lastId = 0
  const waiting = new Map<number, { resolve: (result: any) => void; reject: (error: Error) => void }>()
  /** What the process is waiting for, by its own IDs. */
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
  const endUnexpectedly = () => end(new Error(`${name} stopped unexpectedly.`))
  child.on('close', endUnexpectedly)
  // What it started can keep its output open after it's gone, and then "close" doesn't come.
  child.on('exit', () => setTimeout(endUnexpectedly, REST_TIME))
  // Nor does it if it goes on without its output, where no answer can come from anymore.
  child.stdout!.on('end', () => setTimeout(endUnexpectedly, REST_TIME)).on('error', end)
  child.stdin!.on('error', end)
  // Left alone, a full pipe would stop it.
  child.stderr?.resume()

  const send = (message: object) => child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)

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
    try {
      onNotice?.(method, params)
    } catch (error) {
      // Nothing else would catch it here. Going on could lose what the process said.
      stopNow(error instanceof Error ? error : new Error(String(error)))
    }
  }

  onLines(child.stdout!, (line) => {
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

  return {
    /**
     * The signal tells an MCP server to cancel it. This still waits for an answer then, because the server may finish
     * anyway. If none comes, it rejects once the process ends.
     */
    request(method: string, params: object = {}, signal?: AbortSignal): Promise<any> {
      if (ended) return Promise.reject(ended)
      if (signal?.aborted) return Promise.reject(new Error('This was cancelled.'))
      const id = ++lastId
      const cancel = () => void (ended || send({ method: 'notifications/cancelled', params: { requestId: id } }))
      signal?.addEventListener('abort', cancel, { once: true })
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject })
        send({ id, method, params })
      }).finally(() => signal?.removeEventListener('abort', cancel))
    },
    /** Says something that has no answer. */
    notify: (method: string, params?: object): void => void (ended || send({ method, params })),
    /** Something the process asked was settled without an answer. */
    drop: (id: number | string): void => asked.get(id)?.abort(),
    /** Rejects when the process ends, and never resolves. */
    failed,
    /** Lets the process save what it has and end by itself, or ends it if it doesn't. Resolves once it has ended. */
    close(): Promise<void> {
      end(new Error(`${name} was closed.`))
      return endInput(child)
    },
    /** Ends the process now, failing whatever still waits with an error. */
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

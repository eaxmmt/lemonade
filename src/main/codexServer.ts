import type { ChildProcess } from 'node:child_process'
import { startAgent } from './agents.ts'
import { openRpc } from './rpc.ts'

interface Options {
  cwd: string
  onNotice?: (method: string, params: any) => void
  /** Answers something Codex asks. The signal aborts if the answer stops mattering. */
  onRequest?: (method: string, params: any, signal: AbortSignal) => Promise<object>
}

export type CodexServer = ReturnType<typeof openCodex>

/** Starts Codex's app-server. Close it when done. */
export function openCodex({ cwd, onNotice, onRequest }: Options, start: (cwd: string) => ChildProcess | null = (cwd) => startAgent('codex', ['app-server'], { cwd })) {
  const child = start(cwd)
  if (!child) throw new Error("Codex isn't installed.")
  const rpc = openRpc(child, {
    name: 'Codex',
    onRequest,
    onNotice(method, params) {
      if (method === 'serverRequest/resolved') rpc.drop(params?.requestId)
      onNotice?.(method, params)
    },
  })
  const ready = rpc
    .request('initialize', {
      clientInfo: { name: 'lemonade', title: 'Lemonade', version: '0.1.0' },
      capabilities: { experimentalApi: true, requestAttestation: false },
    })
    .then(() => rpc.notify('initialized'))
  ready.catch(() => {})

  return {
    async request(method: string, params?: object): Promise<any> {
      await ready
      return rpc.request(method, params)
    },
    failed: rpc.failed,
    close: rpc.close,
    stop: rpc.stop,
  }
}

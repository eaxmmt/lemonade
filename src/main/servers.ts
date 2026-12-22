import { spawn, type ChildProcess } from 'node:child_process'
import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import type { AppTools } from './claude.ts'
import { limitedEnv } from './processes.ts'
import { openRpc } from './rpc.ts'

/** An MCP server that's part of Lemonade, instead of a program of its own. */
export interface OwnServer {
  tools: { name: string; description: string; inputSchema: object; _meta?: object }[]
  /** Rejects with what to tell the agent if it didn't work. Images are PNGs in base64. The signal aborts if the agent cancels the call. */
  call: (tool: string, input: Record<string, unknown>, signal: AbortSignal) => Promise<{ text: string; images?: string[] }>
  /** Its calls can take hours. */
  slow?: boolean
}

/** Answers what an agent asks of one. */
async function answerOwn({ tools, call }: OwnServer, method: string, params: any, signal: AbortSignal): Promise<object> {
  if (method === 'ping') return {}
  if (method === 'initialize') {
    return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'Lemonade', version: '1' } }
  }
  if (method === 'tools/list') return { tools }
  if (method !== 'tools/call') throw new Error("Lemonade doesn't have this.")
  try {
    const { text, images = [] } = await call(params.name, params.arguments ?? {}, signal)
    return { content: [{ type: 'text', text }, ...images.map((data) => ({ type: 'image', data, mimeType: 'image/png' }))] }
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }] }
  }
}

/** How long to wait for a slow one, in milliseconds. */
export const SLOW_TIME = 24 * 60 * 60 * 1000

type Program = Exclude<AppTools['servers'][string], OwnServer>

const startProgram = ({ command, args, env }: Program): ChildProcess => spawn(command, args, { windowsHide: true, env: limitedEnv(env) })

/** Runs the MCP servers that agents use. Agents that start servers themselves can give them all of the user's environment, with its API keys. */
export function openServers(servers: AppTools['servers'], start = startProgram) {
  const running = new Map<string, ReturnType<typeof openRpc>>()

  return {
    names: Object.keys(servers),
    isSlow: (name: string): boolean => 'slow' in servers[name]! && servers[name].slow === true,
    /** The signal cancels it. `onNotice` hears what the server says by itself, from when this starts it. */
    async ask(name: string, method: string, params: object = {}, signal: AbortSignal, onNotice?: (method: string, params: any) => void): Promise<any> {
      const server = servers[name]!
      if ('call' in server) return answerOwn(server, method, params, signal)
      if (method === 'initialize') {
        // A second session needs a server of its own.
        running.get(name)?.close()
        running.delete(name)
        // Without capabilities, the server doesn't ask for anything back.
        params = { ...params, capabilities: {} }
      }
      const open = running.get(name) ?? openRpc(start(server), { name, ...(onNotice && { onNotice }) })
      running.set(name, open)
      // MCP doesn't let this one be cancelled.
      return open.request(method, params, method === 'initialize' ? undefined : signal)
    },
    notify: (name: string, method: string): void => running.get(name)?.notify(method),
    close(): void {
      for (const server of running.values()) server.close()
    },
  }
}

export type Servers = ReturnType<typeof openServers>

/** Gives them to Claude, whose SDK passes messages along without a port. */
export function forClaude({ names, isSlow, ask, notify }: Servers): Record<string, McpSdkServerConfigWithInstance> {
  const connect = (name: string) => async (transport: { onmessage?: (message: any) => void; send: (message: object) => Promise<void> }): Promise<void> => {
    // It rejects once the turn is over.
    const send = (message: object) => transport.send({ jsonrpc: '2.0', ...message }).catch(() => {})
    /** Cancels what Claude is waiting for, by its own IDs. */
    const asked = new Map<number | string, AbortController>()
    transport.onmessage = async ({ id, method, params }) => {
      if (method === undefined) return
      if (id === undefined) {
        if (method === 'notifications/initialized') notify(name, method)
        else if (method === 'notifications/cancelled') asked.get(params?.requestId)?.abort()
        return
      }
      const controller = new AbortController()
      asked.set(id, controller)
      const answer = await ask(name, method, params, controller.signal, (method, params) => void send({ method, params })).then(
        (result) => ({ result }),
        (error: Error) => ({ error: { code: -32601, message: error.message } }),
      )
      asked.delete(id)
      // Claude doesn't expect an answer to what it cancelled.
      if (!controller.signal.aborted) await send({ id, ...answer })
    }
  }
  // The SDK only ever connects them. Its own kind would need another package.
  const instance = (name: string) => ({ connect: connect(name) }) as unknown as McpSdkServerConfigWithInstance['instance']
  // Otherwise Claude Code gives up on calls that say nothing for a while, or goes on without their answer. The SDK's types leave out the second setting.
  const patience = { timeout: SLOW_TIME, disableAutoBackground: true }
  return Object.fromEntries(names.map((name) => [name, { type: 'sdk', name, instance: instance(name), ...(isSlow(name) && patience) }]))
}

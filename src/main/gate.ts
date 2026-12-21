import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { AppTools } from './claude.ts'
import { answerOwn, type OwnServer } from './ownServer.ts'
import { limitedEnv } from './processes.ts'
import { openRpc } from './rpc.ts'

type Server = Exclude<AppTools['servers'][string], OwnServer>

interface Options {
  servers: AppTools['servers']
  /** Why a call may not go through, or null if it may. */
  check: (server: string, tool: string, input: Record<string, unknown>) => string | null
  /** Tools to leave out. */
  isHidden: (server: string, tool: string) => boolean
  /** A call that went through. */
  onResult: (server: string, tool: string, input: Record<string, unknown>, result: unknown) => void
}

export type Gate = Awaited<ReturnType<typeof openGate>>

const startServer = ({ command, args, env }: Server): ChildProcess => spawn(command, args, { windowsHide: true, env: limitedEnv(env) })

/**
 * Puts Lemonade between an agent and the MCP servers it uses. Antigravity can let calls through without asking,
 * so asking isn't enough to keep a thread to its own place. Only this PC can reach it, and only with the token.
 */
export async function openGate({ servers, check, isHidden, onResult }: Options, start = startServer) {
  const token = randomBytes(32).toString('hex')
  const running = new Map<string, ReturnType<typeof openRpc>>()

  function ask(name: string, method: string, params: object): Promise<any> {
    const server = servers[name]!
    if ('call' in server) return answerOwn(server, method, params)
    const open = running.get(name) ?? openRpc(start(server), { name })
    running.set(name, open)
    return open.request(method, params)
  }

  async function answer(name: string, method: string, params: any): Promise<unknown> {
    if (method === 'ping') return {}
    if (method === 'initialize') {
      // A second session needs a server of its own.
      running.get(name)?.close()
      running.delete(name)
      // Without capabilities, the server doesn't ask for anything back.
      return ask(name, 'initialize', { ...params, capabilities: {} })
    }
    if (method === 'tools/list') {
      const result = await ask(name, method, params)
      return { ...result, tools: result.tools.filter((tool: { name: string }) => !isHidden(name, tool.name)) }
    }
    if (method !== 'tools/call') throw new Error("Lemonade doesn't pass this on.")
    const input = params.arguments ?? {}
    // The agent adds this for itself.
    const { toolSummary: _, ...passed } = input
    const refused = isHidden(name, params.name) ? "This tool isn't available." : check(name, params.name, passed)
    if (refused !== null) return { isError: true, content: [{ type: 'text', text: refused }] }
    const result = await ask(name, method, { name: params.name, arguments: passed })
    onResult(name, params.name, passed, result)
    return result
  }

  const web = createServer(async (request, response): Promise<void> => {
    const name = request.url?.slice(1) ?? ''
    if (request.headers.authorization !== `Bearer ${token}` || !Object.hasOwn(servers, name)) return void response.writeHead(403).end()
    if (request.method !== 'POST') return void response.writeHead(405).end()
    const reply = (status: number, body: object): void => void response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', ...body }))
    let message: any
    try {
      message = JSON.parse(await read(request))
    } catch {
      return reply(400, { id: null, error: { code: -32700, message: "That isn't JSON." } })
    }
    const { id, method, params } = message ?? {}
    if (id === undefined) {
      if (method === 'notifications/initialized') running.get(name)?.notify(method)
      return void response.writeHead(202).end()
    }
    try {
      reply(200, { id, result: await answer(name, method, params) })
    } catch (error) {
      reply(200, { id, error: { code: -32601, message: error instanceof Error ? error.message : String(error) } })
    }
  })
  await new Promise<void>((resolve, reject) => web.once('error', reject).listen(0, '127.0.0.1', resolve))
  const { port } = web.address() as AddressInfo

  return {
    /** How the agent reaches each server. */
    servers: Object.keys(servers).map((name) => ({
      type: 'http',
      name,
      url: `http://127.0.0.1:${port}/${name}`,
      headers: [{ name: 'Authorization', value: `Bearer ${token}` }],
    })),
    close(): void {
      web.close()
      web.closeAllConnections()
      for (const server of running.values()) server.close()
    },
  }
}

async function read(request: IncomingMessage): Promise<string> {
  const parts: Buffer[] = []
  for await (const part of request) parts.push(part)
  return Buffer.concat(parts).toString()
}

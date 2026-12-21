import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'

/** An MCP server that's part of Lemonade, instead of a program of its own. */
export interface OwnServer {
  tools: { name: string; description: string; inputSchema: object }[]
  /** Rejects with what to tell the agent if it didn't work. Images are PNGs in base64. */
  call: (tool: string, input: Record<string, unknown>) => Promise<{ text: string; images?: string[] }>
}

/** Answers what an agent asks of one. */
export async function answerOwn({ tools, call }: OwnServer, method: string, params: any): Promise<object> {
  if (method === 'ping') return {}
  if (method === 'initialize') {
    return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'Lemonade', version: '1' } }
  }
  if (method === 'tools/list') return { tools }
  if (method !== 'tools/call') throw new Error("Lemonade doesn't have this.")
  try {
    const { text, images = [] } = await call(params.name, params.arguments ?? {})
    return { content: [{ type: 'text', text }, ...images.map((data) => ({ type: 'image', data, mimeType: 'image/png' }))] }
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }] }
  }
}

/** Gives one to Claude, whose SDK passes messages along without a port or a program. */
export function forClaude(name: string, server: OwnServer): McpSdkServerConfigWithInstance {
  const instance = {
    async connect(transport: { onmessage?: (message: any) => void; send: (message: object) => Promise<void> }): Promise<void> {
      transport.onmessage = async ({ id, method, params }) => {
        if (id === undefined || method === undefined) return
        const answer = await answerOwn(server, method, params).then(
          (result) => ({ result }),
          (error: Error) => ({ error: { code: -32601, message: error.message } }),
        )
        // It rejects once the turn is over.
        await transport.send({ jsonrpc: '2.0', id, ...answer }).catch(() => {})
      }
    },
  }
  // The SDK only ever connects it. Its own kind would need another package.
  return { type: 'sdk', name, instance: instance as unknown as McpSdkServerConfigWithInstance['instance'] }
}

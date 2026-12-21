import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forClaude, type OwnServer } from './ownServer.ts'

const server: OwnServer = {
  tools: [{ name: 'look', description: 'Looks.', inputSchema: { type: 'object' } }],
  async call(tool, input) {
    if (tool !== 'look') throw new Error('No such tool.')
    return { text: JSON.stringify(input), images: ['AAAA'] }
  },
}

/** Connects as Claude's SDK would, and returns what the server says to one message. */
async function ask(method: string, params?: object): Promise<any> {
  const transport = { onmessage: (_message: object) => {}, send: async (_message: object) => {} }
  await forClaude('blender', server).instance.connect(transport as never)
  return new Promise((resolve) => {
    transport.send = async (message) => resolve(message)
    transport.onmessage({ jsonrpc: '2.0', id: 7, method, params })
  })
}

test("Lemonade's own tools answer with text, images and errors", async () => {
  assert.equal((await ask('initialize', { protocolVersion: '2025-11-25' })).result.protocolVersion, '2025-11-25')
  assert.deepEqual((await ask('tools/list')).result, { tools: server.tools })
  assert.deepEqual(await ask('tools/call', { name: 'look', arguments: { a: 1 } }), {
    jsonrpc: '2.0', id: 7, result: { content: [{ type: 'text', text: '{"a":1}' }, { type: 'image', data: 'AAAA', mimeType: 'image/png' }] },
  })
  assert.deepEqual((await ask('tools/call', { name: 'other' })).result, { isError: true, content: [{ type: 'text', text: 'No such tool.' }] })
  assert.equal((await ask('resources/list')).error.code, -32601)
})

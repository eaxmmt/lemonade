import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { openGate } from './gate.ts'

/** Stands in for an MCP server, and remembers what reached it. */
function fakeServer() {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), exitCode: 0 })
  const heard: any[] = []
  child.stdin.on('data', (data) => {
    for (const line of String(data).trim().split('\n')) {
      const message = JSON.parse(line)
      heard.push(message)
      const result = message.method === 'tools/list' ? { tools: [{ name: 'run' }, { name: 'secret' }] } : { content: [], did: message.params?.name }
      if (message.id !== undefined) child.stdout.write(`${JSON.stringify({ id: message.id, result })}\n`)
    }
  })
  return { heard, start: () => child as unknown as ChildProcess }
}

async function open(servers: Parameters<typeof openGate>[0]['servers'] = { studio: { command: '', args: [] } }) {
  const { heard, start } = fakeServer()
  const results: unknown[] = []
  const gate = await openGate(
    {
      servers,
      check: (_server, _tool, input) => (input['place'] === 'mine' ? null : 'Not your place.'),
      isHidden: (_server, tool) => tool === 'secret',
      onResult: (server, tool, input) => results.push([server, tool, input]),
    },
    start,
  )
  const [{ url, headers }] = gate.servers as [(typeof gate.servers)[number]]
  const post = (message: object, authorization = headers[0]!.value) => fetch(url, { method: 'POST', headers: { authorization }, body: JSON.stringify(message) })
  const ask = async (method: string, params: object = {}): Promise<any> => (await post({ id: 1, method, params })).json()
  return { gate, heard, results, url, post, ask }
}

test('only calls that pass the check reach the server', async () => {
  const { gate, heard, results, ask } = await open()
  const refused = await ask('tools/call', { name: 'run', arguments: { place: 'other' } })
  assert.deepEqual(refused.result, { isError: true, content: [{ type: 'text', text: 'Not your place.' }] })
  assert.equal((await ask('tools/call', { name: 'secret', arguments: { place: 'mine' } })).result.isError, true)
  assert.equal(heard.length, 0)
  assert.equal((await ask('tools/call', { name: 'run', arguments: { place: 'mine', toolSummary: 'x' } })).result.did, 'run')
  assert.deepEqual(heard[0].params, { name: 'run', arguments: { place: 'mine' } })
  assert.deepEqual(results, [['studio', 'run', { place: 'mine' }]])
  gate.close()
})

test('hidden tools are not listed, and other methods are not passed on', async () => {
  const { gate, heard, ask } = await open()
  // Studio's server ends if anything comes before this.
  assert.ok((await ask('server/discover')).error)
  await ask('initialize', { protocolVersion: '1', capabilities: { roots: {} } })
  assert.deepEqual(heard.map(({ method, params }) => [method, params.capabilities]), [['initialize', {}]])
  assert.deepEqual((await ask('tools/list')).result.tools, [{ name: 'run' }])
  gate.close()
})

test('nothing gets in without the token', async () => {
  const { gate, heard, post, url } = await open()
  const call = { id: 1, method: 'tools/call', params: { name: 'run', arguments: { place: 'mine' } } }
  assert.equal((await post(call, 'Bearer guess')).status, 403)
  assert.equal((await fetch(url, { method: 'POST', body: '{}' })).status, 403)
  assert.equal(heard.length, 0)
  gate.close()
})

test("Lemonade's own servers answer without a program, after the same check", async () => {
  const { gate, heard, ask } = await open({ own: { tools: [{ name: 'run', description: '', inputSchema: {} }], call: async (tool, input) => ({ text: `${tool} ${input['place']}` }) } })
  assert.equal((await ask('initialize', { protocolVersion: '1' })).result.protocolVersion, '1')
  assert.equal((await ask('tools/list')).result.tools.length, 1)
  assert.deepEqual((await ask('tools/call', { name: 'run', arguments: { place: 'mine' } })).result.content, [{ type: 'text', text: 'run mine' }])
  assert.equal((await ask('tools/call', { name: 'run', arguments: { place: 'other' } })).result.isError, true)
  assert.equal(heard.length, 0)
  gate.close()
})

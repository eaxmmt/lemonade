import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { openGate } from './gate.ts'
import type { OwnServer } from './servers.ts'

/** Stands in for an MCP server, and remembers what reached it. */
function fakeServer() {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), exitCode: 0 })
  const heard: any[] = []
  child.stdin.on('data', (data) => {
    for (const line of String(data).trim().split('\n')) {
      const message = JSON.parse(line)
      heard.push(message)
      const result = message.method === 'tools/list' ? { tools: [{ name: 'run' }] } : { content: [], did: message.params?.name }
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
  assert.equal(heard.length, 0)
  assert.equal((await ask('tools/call', { name: 'run', arguments: { place: 'mine', toolSummary: 'x' } })).result.did, 'run')
  assert.deepEqual(heard[0].params, { name: 'run', arguments: { place: 'mine' } })
  assert.deepEqual(results, [['studio', 'run', { place: 'mine' }]])
  gate.close()
})

test('tools are listed, and other methods are not passed on', async () => {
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

test('a call ends when the agent cancels it or hangs up, and no other call does', async () => {
  const signals: Record<string, AbortSignal> = {}
  const call: OwnServer['call'] = (_tool, input, signal) => {
    signals[String(input['call'])] = signal
    return input['call'] === 'quick' ? Promise.resolve({ text: '' }) : new Promise(() => {})
  }
  const { gate, post, url } = await open({ own: { tools: [], call } })
  const { headers } = gate.servers[0]!
  const connect = async () => {
    const session = (await post({ id: 0, method: 'initialize', params: {} })).headers.get('mcp-session-id')!
    return (message: object, signal?: AbortSignal) =>
      fetch(url, { method: 'POST', headers: { authorization: headers[0]!.value, 'mcp-session-id': session }, body: JSON.stringify(message), ...(signal && { signal }) })
  }
  const [first, second] = [await connect(), await connect()]
  const run = (call: string) => ({ id: 1, method: 'tools/call', params: { name: 'run', arguments: { place: 'mine', call } } })
  const until = async (done: () => unknown) => {
    while (!done()) await new Promise((resolve) => setTimeout(resolve, 5))
  }
  assert.equal((await first(run('quick'))).status, 200)
  const cancelled = first(run('a'))
  const hangUp = new AbortController()
  const dropped = second(run('b'), hangUp.signal)
  dropped.catch(() => {})
  await until(() => signals['a'] && signals['b'])
  await first({ method: 'notifications/cancelled', params: { requestId: 1 } })
  assert.equal((await cancelled).status, 202)
  assert.deepEqual([signals['a']!.aborted, signals['b']!.aborted], [true, false])
  hangUp.abort()
  await until(() => signals['b']!.aborted)
  gate.close()
  assert.equal(signals['quick']!.aborted, false)
})

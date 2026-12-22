import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { forClaude, openServers, type OwnServer } from './servers.ts'

const own: OwnServer = {
  tools: [{ name: 'look', description: 'Looks.', inputSchema: { type: 'object' } }],
  async call(tool, input) {
    if (tool !== 'look') throw new Error('No such tool.')
    return { text: JSON.stringify(input), images: ['AAAA'] }
  },
}

/** Says a notice of its own, then answers everything with the variables it was given. */
const PROGRAM = `require('node:readline').createInterface(process.stdin).on('line', (line) => {
  const { id, params } = JSON.parse(line)
  if (id === undefined) return
  console.log(JSON.stringify({ method: 'notifications/tools/list_changed' }))
  console.log(JSON.stringify({ id, result: { params, key: process.env.LEMONADE_TEST_API_KEY ?? null, added: process.env.ADDED } }))
})`

/** Answers a call only after it's cancelled, with what it was told. */
const PATIENT = `let call
require('node:readline').createInterface(process.stdin).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (method === 'notifications/cancelled') console.log(JSON.stringify({ id: call, result: { same: params.requestId === call } }))
  else if (id !== undefined) call = id
})`

/** Connects as Claude's SDK would. `ask` gives everything the server says until its answer. */
async function connect(t: TestContext, server: Parameters<typeof openServers>[0][string]) {
  const servers = openServers({ it: server })
  t.after(servers.close)
  const transport = { onmessage: (_message: object) => {}, send: async (_message: object) => {} }
  await forClaude(servers)['it']!.instance.connect(transport as never)
  return (method: string, params?: object): Promise<any[]> =>
    new Promise((resolve) => {
      const said: object[] = []
      transport.send = async (message) => {
        said.push(message)
        if ('id' in message) resolve(said)
      }
      transport.onmessage({ jsonrpc: '2.0', id: 7, method, params })
    })
}

test("Lemonade's own tools answer with text, images and errors", async (t) => {
  const ask = await connect(t, own)
  assert.equal((await ask('initialize', { protocolVersion: '2025-11-25' }))[0].result.protocolVersion, '2025-11-25')
  assert.deepEqual((await ask('tools/list'))[0].result, { tools: own.tools })
  assert.deepEqual(await ask('tools/call', { name: 'look', arguments: { a: 1 } }), [
    { jsonrpc: '2.0', id: 7, result: { content: [{ type: 'text', text: '{"a":1}' }, { type: 'image', data: 'AAAA', mimeType: 'image/png' }] } },
  ])
  assert.deepEqual((await ask('tools/call', { name: 'other' }))[0].result, { isError: true, content: [{ type: 'text', text: 'No such tool.' }] })
  assert.equal((await ask('resources/list'))[0].error.code, -32601)
})

test('only slow tools keep Claude waiting', () => {
  const configs = forClaude(openServers({ fast: own, slow: { ...own, slow: true } }))
  const patience = (name: string) => { const { timeout, disableAutoBackground } = configs[name] as { timeout?: number; disableAutoBackground?: boolean }; return [timeout, disableAutoBackground] }
  assert.deepEqual([patience('fast'), patience('slow')], [[undefined, undefined], [86_400_000, true]])
})

test("Claude reaches a program's tools, which don't get the user's keys", async (t) => {
  process.env['LEMONADE_TEST_API_KEY'] = 'secret'
  t.after(() => delete process.env['LEMONADE_TEST_API_KEY'])
  // The tests can run in Electron too.
  const ask = await connect(t, { command: process.execPath, args: ['-e', PROGRAM], env: { ADDED: '1', ELECTRON_RUN_AS_NODE: '1' } })
  const result = { params: { a: 1, capabilities: {} }, key: null, added: '1' }
  assert.deepEqual(await ask('initialize', { a: 1, capabilities: { roots: {} } }), [
    { jsonrpc: '2.0', method: 'notifications/tools/list_changed', params: undefined },
    { jsonrpc: '2.0', id: 7, result },
  ])
})

test('Claude can cancel one call, which then gets no answer', async (t) => {
  const signals: AbortSignal[] = []
  const call: OwnServer['call'] = (_tool, _input, signal) =>
    new Promise((_resolve, reject) => {
      signals.push(signal)
      signal.addEventListener('abort', () => reject(new Error('Cancelled.')))
    })
  const servers = openServers({ it: { ...own, call } })
  t.after(servers.close)
  const said: object[] = []
  const transport = { onmessage: (_message: object) => {}, send: async (message: object) => void said.push(message) }
  await forClaude(servers)['it']!.instance.connect(transport as never)
  for (const id of [1, 2]) transport.onmessage({ id, method: 'tools/call', params: { name: 'look' } })
  // One that's already over, or never was, changes nothing.
  transport.onmessage({ method: 'notifications/cancelled', params: { requestId: 9 } })
  transport.onmessage({ method: 'notifications/cancelled', params: { requestId: 1 } })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(signals.map(({ aborted }) => aborted), [true, false])
  assert.deepEqual(said, [])
})

test('a program hears which call was cancelled, and can still answer it', async (t) => {
  const servers = openServers({ it: { command: process.execPath, args: ['-e', PATIENT], env: { ELECTRON_RUN_AS_NODE: '1' } } })
  t.after(servers.close)
  const controller = new AbortController()
  const answer = servers.ask('it', 'tools/call', { name: 'x' }, controller.signal)
  controller.abort()
  assert.deepEqual(await answer, { same: true })
  await assert.rejects(servers.ask('it', 'tools/call', {}, controller.signal), /cancelled/)
})

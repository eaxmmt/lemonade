import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { openCodex } from './codexServer.ts'

const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

/** Stands in for Codex. `say` sends Lemonade a message, and `heard` is what Lemonade sent. */
function fakeCodex() {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), exitCode: 0 })
  const heard: any[] = []
  const say = (message: object) => child.stdout.write(`${JSON.stringify(message)}\n`)
  child.stdin.on('data', (data) => {
    for (const line of String(data).trim().split('\n')) {
      heard.push(JSON.parse(line))
      if (heard.at(-1).method === 'initialize') say({ id: heard.at(-1).id, result: {} })
    }
  })
  return { child, heard, say, start: () => child as unknown as ChildProcess }
}

test('questions go out once Codex is ready, and get their own answers', async () => {
  const { heard, say, start } = fakeCodex()
  const codex = openCodex({ cwd: '.' }, start)
  const [one, two] = [codex.request('one'), codex.request('two')]
  await settle()
  assert.deepEqual(heard.map(({ method }) => method), ['initialize', 'initialized', 'one', 'two'])
  say({ id: heard[3].id, error: { message: 'No' } })
  say({ id: heard[2].id, result: 1 })
  assert.equal(await one, 1)
  await assert.rejects(two, /No/)
})

test("Codex's own questions are answered, and dropped when they stop mattering", async () => {
  const { heard, say, start } = fakeCodex()
  const signals: AbortSignal[] = []
  openCodex({ cwd: '.', onRequest: async (method, _params, signal) => {
    signals.push(signal)
    if (method === 'odd') throw new Error('What?')
    return { fine: true }
  } }, start)
  say({ id: 'a', method: 'allow', params: {} })
  say({ id: 'b', method: 'odd', params: {} })
  await settle()
  assert.deepEqual(heard.find(({ id }) => id === 'a').result, { fine: true })
  assert.match(heard.find(({ id }) => id === 'b').error.message, /What/)

  const waiting = fakeCodex()
  openCodex({ cwd: '.', onRequest: (_method, _params, signal) => (signals.push(signal), new Promise(() => {})) }, waiting.start)
  waiting.say({ id: 7, method: 'allow', params: {} })
  waiting.say({ method: 'serverRequest/resolved', params: { requestId: 7 } })
  await settle()
  assert.equal(signals.at(-1)?.aborted, true)
})

test("a crash ends what waits, even if something Codex started keeps its output open, and so does closing it", async () => {
  const { child, start } = fakeCodex()
  const codex = openCodex({ cwd: '.' }, start)
  const waiting = codex.request('one')
  child.emit('exit', 1)
  const deaf = fakeCodex()
  const unheard = openCodex({ cwd: '.' }, deaf.start).request('one')
  deaf.child.stdout.end()
  await Promise.all([assert.rejects(waiting, /stopped unexpectedly/), assert.rejects(unheard, /stopped unexpectedly/)])
})

test('nothing that arrives after the end is passed on', async () => {
  for (const how of ['close', 'stop'] as const) {
    const { say, start } = fakeCodex()
    const heard: string[] = []
    const codex = openCodex({ cwd: '.', onNotice: (method) => heard.push(method) }, start)
    say({ method: 'early' })
    await settle()
    codex[how](new Error('Enough'))
    say({ method: 'late' })
    await settle()
    assert.deepEqual(heard, ['early'], how)
  }
})

test("a message that can't be handled ends Codex with the reason", async () => {
  const { child, say, start } = fakeCodex()
  const codex = openCodex({ cwd: '.', onNotice: (_method, { item }) => item.type }, start)
  child.stdout.write('null\n5\nnot JSON\n')
  say({ method: 'item/completed' })
  await assert.rejects(codex.failed, /undefined/)
})

test('everything fails when Codex ends', async () => {
  const { child, start } = fakeCodex()
  const codex = openCodex({ cwd: '.' }, start)
  const question = codex.request('one')
  await settle()
  child.emit('close')
  await assert.rejects(question, /stopped/)
  await assert.rejects(codex.failed, /stopped/)
  await assert.rejects(codex.request('two'), /stopped/)
  assert.throws(() => openCodex({ cwd: '.' }, () => null), /isn't installed/)
})

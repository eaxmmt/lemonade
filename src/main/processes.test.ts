import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { endInput, finish, limitedEnv, onLines, stop } from './processes.ts'

const node = (script: string) => spawn(process.execPath, ['-e', script])

test('a process that ends says how', async () => {
  const { code, output, errors, late } = await finish(node("console.log('out'); console.error('err'); process.exitCode = 3"), 20_000)
  assert.deepEqual([code, output, errors, late], [3, 'out\n', 'err', false])
})

test("it's over once a process ends, even if one it started keeps its output open", async (t) => {
  const child = node(`
    const { pid } = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] })
    process.stdout.write(String(pid), () => process.exit())`)
  const { code, output, late } = await finish(child, 20_000)
  t.after(() => process.kill(Number(output)))
  assert.deepEqual([code, late], [0, false])
})

test('one that takes too long is stopped', async () => {
  const { late } = await finish(node('setTimeout(() => {}, 30000)'), 200)
  assert.equal(late, true)
})

test('one that ignores the end of its input is stopped', async (t) => {
  const child = node("setTimeout(() => {}, 30000); console.log('ready')")
  t.after(() => stop(child))
  await once(child.stdout, 'data')
  await Promise.all([endInput(child, 100), once(child, 'exit')])
  await endInput(child)
})

test('closing the input waits until the process has ended', async () => {
  const child = node("process.stdin.resume().on('end', () => setTimeout(() => process.exit(7), 200)); console.log('ready')")
  await once(child.stdout, 'data')
  await endInput(child)
  assert.equal(child.exitCode, 7)
})

test('lines arrive whole, whatever is in them', async () => {
  const output = new PassThrough()
  const heard: string[] = []
  onLines(output, (line) => heard.push(line))
  // JSON leaves these as they are, and é takes two bytes.
  const bytes = Buffer.from('{"a":"\u2028\u2029é"}\nb\n\nunfinished')
  for (const byte of bytes) output.write(Buffer.from([byte]))
  output.end()
  await once(output, 'end')
  assert.deepEqual(heard, ['{"a":"\u2028\u2029é"}', 'b', ''])
})

test("others' programs don't get the user's keys", (t) => {
  process.env['LEMONADE_TEST_API_KEY'] = 'secret'
  t.after(() => delete process.env['LEMONADE_TEST_API_KEY'])
  const env = limitedEnv({ ADDED: '1' })
  assert.equal(env['LEMONADE_TEST_API_KEY'], undefined)
  assert.deepEqual([env['PATH'], env['ADDED']], [process.env['PATH'], '1'])
})

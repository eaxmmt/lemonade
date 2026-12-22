import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { test, type TestContext } from 'node:test'
import { linkBlender } from './blenderLink.ts'

async function open(t: TestContext) {
  const folder = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  const file = path.join(folder, 'blender.json')
  let changed = () => {}
  const link = linkBlender(file, () => changed())
  t.after(() => {
    link.stop()
    rmSync(folder, { recursive: true })
  })
  while (!existsSync(file) || !readFileSync(file, 'utf8')) await new Promise((resolve) => setTimeout(resolve, 5))
  const { port, key } = JSON.parse(readFileSync(file, 'utf8')) as { port: number; key: string }
  return { link, file, port, key, nextChange: () => new Promise<void>((resolve) => (changed = resolve)) }
}

/** Connects as the add-on would. `next` gives what Lemonade says next, or null once it has hung up. */
async function pretend(port: number, key: string) {
  const socket = connect(port, '127.0.0.1').on('error', () => {})
  const lines = createInterface(socket)[Symbol.asyncIterator]()
  const next = async () => {
    const { value, done } = await lines.next()
    return done ? null : JSON.parse(value)
  }
  const say = (message: object) => socket.write(`${JSON.stringify(message)}\n`)
  const hello = await next()
  if (hello) {
    const prove = (who: string) => createHmac('sha256', Buffer.from(key, 'hex')).update(`${who} ${hello.nonce} mine`).digest('hex')
    say({ nonce: 'mine', proof: prove('blender') })
    return { socket, say, next, expected: prove('lemonade') }
  }
  return { socket, say, next, expected: null }
}

test('Blender answers once both sides proved that they know the key', async (t) => {
  const { link, file, port, key, nextChange } = await open(t)
  assert.equal(link.getBlender(), null)
  let change = nextChange()
  const blender = await pretend(port, key)
  assert.deepEqual(await blender.next(), { proof: blender.expected })
  await change

  const ask = link.getBlender()!
  const answers = Promise.all([ask('look', { views: ['front'] }), assert.rejects(ask('run_script', {}), /No such object/)])
  assert.deepEqual(await blender.next(), { id: 1, command: 'look', params: { views: ['front'] } })
  assert.equal((await blender.next()).id, 2)
  blender.say({ id: 2, error: 'No such object' })
  blender.say({ id: 1, result: { text: 'Line\nbreak' } })
  assert.deepEqual((await answers)[0], { text: 'Line\nbreak' })

  // Only one Blender at a time.
  assert.equal((await pretend(port, key)).expected, null)

  change = nextChange()
  const unanswered = assert.rejects(ask('look', {}), /closed/)
  await blender.next()
  blender.socket.destroy()
  await Promise.all([unanswered, change])
  assert.equal(link.getBlender(), null)
  await assert.rejects(ask('look', {}), /closed/)

  link.stop()
  assert.equal(existsSync(file), false)
})

test('nothing gets in without the key', async (t) => {
  const { link, port, nextChange } = await open(t)
  void nextChange().then(() => assert.fail('It got in.'))
  assert.equal(await (await pretend(port, '00'.repeat(32))).next(), null)
  const noisy = await pretend(port, '')
  for (let time = 0; time < 5; time++) noisy.socket.write('x'.repeat(1000))
  assert.equal(await noisy.next(), null)
  assert.equal(link.getBlender(), null)
})

test("a file that can't be written or removed is no reason to crash", async (t) => {
  // A folder in its place refuses both.
  const file = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  t.after(() => rmSync(file, { recursive: true }))
  const reported = new Promise((resolve) => t.mock.method(console, 'error', (...said: unknown[]) => resolve(said[0])))
  const link = linkBlender(file, () => {})
  assert.equal(await reported, "Blender can't connect:")
  link.stop()
  assert.equal(link.getBlender(), null)
})

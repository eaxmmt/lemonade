import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { test } from 'node:test'
import { parsePlaces, watchPlaces } from './studio.ts'

const answer = (studios: object[]) => ({ content: [{ type: 'text', text: JSON.stringify({ studios }) }], isError: false })

test('reads published places and local files from what Studio says', () => {
  const published = { id: 'a', name: 'Roll for Games (placeId: 97732181471990)', placeId: 97732181471990 }
  const places = parsePlaces(
    answer([
      { ...published, id: 'b' },
      published,
      { id: 'c', name: 'Test Obby.rbxlx', file: 'Test Obby.rbxlx' },
      { id: 'd', name: null, file: 'Lobby.rbxl' },
      { id: 'f', name: 'Lobby.rbxlx', file: 'Lobby.rbxlx' },
      { id: 'e', name: null, placeId: 1001 },
    ]),
  )
  assert.deepEqual(places, [
    { placeId: null, name: 'Lobby', studioId: 'd' },
    { placeId: null, name: 'Lobby', studioId: 'f' },
    { placeId: '97732181471990', name: 'Roll for Games', studioId: 'a' },
    { placeId: null, name: 'Test Obby', studioId: 'c' },
  ])
  assert.throws(() => parsePlaces({ content: [{ type: 'text', text: 'Unable to reach Studio' }], isError: true }))
})

/** Each server lists what the next step says, or ends without answering. */
const SERVER = `
const steps = JSON.parse(process.argv[1])
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method } = JSON.parse(line)
  if (id === undefined) return
  const step = method === 'initialize' ? {} : steps.length > 1 ? steps.shift() : steps[0]
  if (step === 'end') process.exit()
  if (step === 'hang') return
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result: step }))
})`

/** Watches fake servers until `count` changes, then returns every change. */
async function watch(t: { after: (stop: () => void) => void }, servers: unknown[][], count: number) {
  const seen: unknown[] = []
  await new Promise<void>((resolve) => {
    const watcher = watchPlaces(
      () => {
        seen.push(watcher.getOpen())
        if (seen.length === count) resolve()
      },
      {
        start: () => {
          const steps = servers.length > 1 ? servers.shift() : servers[0]
          return spawn(process.execPath, ['-e', SERVER, JSON.stringify(steps)], { stdio: ['pipe', 'pipe', 'ignore'] })
        },
        isRunning: async () => true,
        interval: 5,
        time: 1000,
      },
    )
    t.after(watcher.stop)
  })
  return seen
}

const obby = { id: 'a', name: 'Obby (placeId: 1)', placeId: 1 }
const lobby = { id: 'b', name: 'Lobby.rbxl', file: 'Lobby.rbxl' }
const open = (...places: object[]) => ({ places, unseen: false })
const OBBY = { placeId: '1', name: 'Obby', studioId: 'a' }
const LOBBY = { placeId: null, name: 'Lobby', studioId: 'b' }

test('says when places open and close, and only then', async (t) => {
  const steps = [answer([obby]), answer([obby]), answer([lobby, obby]), answer([obby, lobby]), answer([lobby]), answer([])]
  assert.deepEqual(await watch(t, [steps], 4), [open(OBBY), open(LOBBY, OBBY), open(LOBBY), { places: [], unseen: true }])
})

test("Studio's server runs only while Studio does", async (t) => {
  let running = false
  let checks = 0
  const servers: ChildProcess[] = []
  const watcher = watchPlaces(() => {}, {
    start: () => {
      const server = spawn(process.execPath, ['-e', SERVER, JSON.stringify([answer([])])], { stdio: ['pipe', 'pipe', 'ignore'] })
      servers.push(server)
      return server
    },
    isRunning: async () => (checks++, running),
    interval: 5,
    closedInterval: 5,
  })
  t.after(watcher.stop)
  const until = async (done: () => boolean) => {
    while (!done()) await new Promise((resolve) => setTimeout(resolve, 5))
  }
  await until(() => checks > 3)
  assert.equal(servers.length, 0)
  running = true
  await until(() => watcher.getOpen().unseen)
  running = false
  await until(() => servers[0]!.exitCode !== null)
  assert.equal(servers.length, 1)
  assert.deepEqual(watcher.getOpen(), { places: [], unseen: false })
})

for (const failure of ['end', 'hang']) {
  test(`starts the server again when it fails (${failure})`, async (t) => {
    const seen = await watch(t, [[answer([obby]), failure], [answer([obby])]], 3)
    assert.deepEqual(seen, [open(OBBY), { places: [], unseen: true }, open(OBBY)])
  })
}

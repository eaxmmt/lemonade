import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import type { TurnEvent } from '../shared.ts'
import type { Turn } from './claude.ts'
import { openDb, type Db } from './db.ts'
import { createTurns } from './turns.ts'

let db: Db
let events: TurnEvent[]
/** Turns that have started, each finished by hand. */
let started: { turn: Turn; finish: () => void; fail: (error: Error) => void }[]
let turns: ReturnType<typeof createTurns>

beforeEach(() => {
  db = openDb(':memory:', 'C:\\Lemonade')
  events = []
  started = []
  turns = createTurns(
    db,
    (turn) => new Promise((finish, fail) => started.push({ turn, finish, fail })),
    (event) => events.push(event),
  )
  db.createGroup('Obby', 'D:\\obby')
})

afterEach(() => db.close())

const newThread = () => db.createThread(db.getState().groups[0]!.id)
const saved = (id: string) => turns.getConversation(id).messages.map(({ role, text }) => [role, text])
const settle = () => new Promise((resolve) => setImmediate(resolve))

test('a reply streams, is saved, and the next message resumes the session', async () => {
  const id = newThread()
  turns.sendMessage(id, ' Build a lobby ')
  const { turn, finish } = started[0]!
  assert.equal(turn.folder, 'D:\\obby')
  assert.equal(turn.message, 'Build a lobby')
  assert.equal(turn.sessionId, null)
  assert.equal(turns.getConversation(id).draft, '')

  turn.onSession('session-1')
  turn.onDelta('Do')
  turn.onDelta('ne')
  assert.equal(turns.getConversation(id).draft, 'Done')
  assert.deepEqual(events.at(-1), { threadId: id, draft: 'Done' })
  turn.onText('Done')
  finish()
  await settle()

  assert.deepEqual(turns.getConversation(id).draft, null)
  assert.deepEqual(saved(id), [['user', 'Build a lobby'], ['assistant', 'Done']])
  turns.sendMessage(id, 'Now a shop')
  assert.equal(started[1]!.turn.sessionId, 'session-1')
})

test('a failed turn keeps the text it wrote, and the next message clears the error', async () => {
  const id = newThread()
  turns.sendMessage(id, 'Build a lobby')
  started[0]!.turn.onDelta('Starting with')
  started[0]!.fail(new Error('Usage limit reached'))
  await settle()

  assert.deepEqual(saved(id), [['user', 'Build a lobby'], ['assistant', 'Starting with']])
  assert.equal(turns.getConversation(id).error, 'Usage limit reached')
  assert.equal(turns.getConversation(id).draft, null)
  turns.sendMessage(id, 'Try again')
  assert.equal(turns.getConversation(id).error, null)
})

test('threads work side by side without mixing', async () => {
  const [one, two] = [newThread(), newThread()]
  turns.sendMessage(one, 'One')
  turns.sendMessage(two, 'Two')
  started[0]!.turn.onDelta('First')
  started[1]!.turn.onText('Second')
  started[1]!.finish()
  await settle()
  assert.equal(turns.getConversation(one).draft, 'First')
  assert.deepEqual(saved(two), [['user', 'Two'], ['assistant', 'Second']])
})

test('sending unsettles the thread', () => {
  const id = newThread()
  db.setSettled(id, true)
  turns.sendMessage(id, 'Hello')
  assert.equal(db.getState().threads[0]?.settledAt, null)
})

test('a message that cannot be sent is refused and not saved', () => {
  const id = newThread()
  assert.throws(() => turns.sendMessage(id, '  '))
  assert.throws(() => turns.sendMessage('missing', 'Hello'))
  turns.sendMessage(id, 'Hello')
  assert.throws(() => turns.sendMessage(id, 'Hello again'), /still working/)
  assert.deepEqual(saved(id), [['user', 'Hello']])
  assert.equal(started.length, 1)
})

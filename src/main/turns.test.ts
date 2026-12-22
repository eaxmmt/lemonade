import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import type { Access, AgentModel, Answer, ModelSettings, Place, TurnEvent } from '../shared.ts'
import { LostSession, type Turn } from './claude.ts'
import { openDb, type Db } from './db.ts'
import { createTurns, titleFrom } from './turns.ts'

let db: Db
let events: TurnEvent[]
/** Turns that have started, each finished by hand. */
let started: { turn: Turn; finish: () => void; fail: (error: Error) => void }[]
let turns: ReturnType<typeof createTurns>
let places: Place[]
let models: AgentModel[]
let dir: string
let obby: string

/** As after starting Lemonade, which only has what's saved. */
function start() {
  turns = createTurns(
    db,
    (turn) => new Promise((finish, fail) => started.push({ turn, finish, fail })),
    (event) => events.push(event),
    () => places,
    () => null,
    async () => models,
  )
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  obby = path.join(dir, 'obby')
  mkdirSync(obby)
  db = openDb(':memory:', path.join(dir, 'Lemonade'))
  events = []
  places = []
  models = [{ id: 'gpt-7-old', name: 'GPT-7 Old', older: true }, { id: 'gpt-7', name: 'GPT-7', older: false }]
  started = []
  start()
  db.createGroup('Obby', obby)
})

afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const settings: ModelSettings = { cli: 'claude', model: 'claude-opus-5-5', effort: 'medium' }
const newThread = () => db.createThread(db.getState().groups[0]!.id)
const saved = (id: string) => turns.getConversation(id).messages.map(({ role, text }) => [role, text])
/** For calls that nobody cancels. */
const going = new AbortController().signal
const settle = () => new Promise((resolve) => setImmediate(resolve))

test('a reply streams, is saved, and the next message resumes the session with its own model', async () => {
  const id = newThread()
  turns.sendMessage(id, ' Build a lobby ', settings)
  const { turn, finish } = started[0]!
  assert.equal(turn.folder, obby)
  assert.equal(turn.message, 'Build a lobby')
  assert.equal(turn.sessionId, null)
  assert.deepEqual([turn.model, turn.effort], ['claude-opus-5-5', 'medium'])
  assert.equal(turns.getConversation(id).draft, '')

  turn.onSession('session-1')
  turn.onDelta('Do')
  turn.onDelta('ne')
  assert.equal(turns.getConversation(id).draft, 'Done')
  turn.onText('Done')
  finish()
  await settle()

  assert.deepEqual(turns.getConversation(id).draft, null)
  assert.deepEqual(saved(id), [['user', 'Build a lobby'], ['assistant', 'Done']])
  turns.sendMessage(id, 'Now a shop', { cli: 'claude', model: 'claude-haiku-5-5', effort: 'low' })
  const next = started[1]!.turn
  assert.equal(next.sessionId, 'session-1')
  assert.deepEqual([next.model, next.effort], ['claude-haiku-5-5', 'low'])
})

test('a draft is sent at most every 50 ms, always with all of it, and not after it was saved or the turn ended', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const id = newThread()
  const sent = () => events.flatMap(({ draft }) => draft ?? [])
  turns.sendMessage(id, 'Build a lobby', settings)
  const { turn, finish } = started[0]!
  t.mock.timers.tick(50)
  events = []

  turn.onDelta('One')
  turn.onDelta(' two')
  turn.onDelta(' three')
  assert.deepEqual(sent(), ['One'])
  assert.equal(turns.getConversation(id).draft, 'One two three')
  t.mock.timers.tick(49)
  assert.deepEqual(sent(), ['One'])
  t.mock.timers.tick(1)
  assert.deepEqual(sent(), ['One', 'One two three'])
  t.mock.timers.tick(500)
  assert.equal(events.length, 2)

  turn.onDelta(' four')
  turn.onDelta(' five')
  turn.onText('One two three four five')
  t.mock.timers.tick(500)
  assert.deepEqual(sent().slice(2), ['One two three four'])

  turn.onDelta('Six')
  turn.onDelta(' seven')
  finish()
  await settle()
  t.mock.timers.tick(500)
  assert.deepEqual(sent().slice(3), ['Six'])
  assert.deepEqual(events.at(-1), { threadId: id })
  assert.deepEqual(saved(id).at(-1), ['assistant', 'Six seven'])
})

test("how long a turn took is saved with its last reply, and never with an earlier turn's", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const id = newThread()
  turns.sendMessage(id, 'Build a lobby', settings)
  started[0]!.turn.onText('Looking')
  started[0]!.turn.onText('Done')
  t.mock.timers.setTime(4000)
  started[0]!.finish()
  await settle()
  turns.sendMessage(id, 'Now a shop', settings)
  t.mock.timers.setTime(9000)
  started[1]!.fail(new Error('Usage limit reached'))
  await settle()
  assert.deepEqual(turns.getConversation(id).messages.map(({ worked }) => worked), [null, null, 3000, null])
})

test("nothing starts in a folder that's gone, until its group is pointed at the new one", async () => {
  const id = newThread()
  const group = db.getState().groups[0]!.id
  const moved = path.join(dir, 'moved')
  renameSync(obby, moved)
  assert.throws(() => turns.sendMessage(id, 'Build a lobby', settings), /folder is missing/)
  assert.deepEqual([started.length, saved(id).length], [0, 0])
  assert.throws(() => turns.setFolder(group, path.join(dir, 'other')), /doesn't exist/)
  const shop = db.createGroup('Shop', null)
  assert.throws(() => turns.setFolder(group, db.getState().groups.find(({ id }) => id === shop)!.folder), /already has a group: Shop/)
  turns.setFolder(group, moved)
  turns.sendMessage(id, 'Build a lobby', settings)
  assert.equal(started[0]!.turn.folder, moved)
  assert.throws(() => turns.setFolder(group, dir), /Stop this group's threads/)
  started[0]!.finish()
  await settle()
})

test('steps are kept in order between messages, and none are left running', async () => {
  const id = newThread()
  turns.sendMessage(id, 'Build a lobby', settings)
  const { turn, finish } = started[0]!
  turn.onStep('a', { kind: 'command', subject: 'npm test', state: 'running', detail: 'npm test' })
  // Rows from the database have no prototype.
  assert.deepEqual({ ...events.at(-1)?.step }, { id: 1, messageId: 1, kind: 'command', subject: 'npm test', state: 'running' })
  turn.onStep('a', { state: 'failed', output: 'x'.repeat(50_000) })
  turn.onText('Looking')
  turn.onStep('b', { kind: 'read', subject: 'a.lua' })
  finish()
  await settle()
  const { steps, messages } = turns.getConversation(id)
  assert.deepEqual(steps.map(({ messageId, subject, state }) => [messageId, subject, state]), [
    [messages[0]!.id, 'npm test', 'failed'],
    [messages[1]!.id, 'a.lua', 'stopped'],
  ])
  const { detail, output } = db.getStep(1)
  assert.equal(detail, 'npm test')
  assert.ok(output!.length < 11_000)
})

const codex: ModelSettings = { cli: 'codex', model: 'gpt-6-luna', effort: 'low' }

test('another CLI can take over a thread, knowing what was said but not what was always allowed', async () => {
  const id = newThread()
  turns.sendMessage(id, 'Build a lobby', settings)
  const { turn, finish } = started[0]!
  assert.equal(turn.history, null)
  turn.onSession('claude-1')
  turn.onPermission('{"claude": "only"}')
  turn.onUsage(2, 40)
  turn.onText('The lobby is done')
  finish()
  await settle()

  turns.sendMessage(id, 'Now a shop', codex)
  const next = started[1]!.turn
  assert.deepEqual([next.cli, next.message, next.sessionId, next.cost, next.permissions], ['codex', 'Now a shop', null, null, []])
  assert.match(next.history!, /Build a lobby[^]*The lobby is done/)
  assert.doesNotMatch(next.history!, /Now a shop/)
  next.onSession('codex-1')
  next.onUsage(1, 10)
  next.onText('The shop is done')
  started[1]!.finish()
  await settle()
  assert.equal(db.getState().threads[0]!.cost, 3)

  // Codex's own session has it now.
  turns.sendMessage(id, 'Now a boss', codex)
  assert.deepEqual(turns.getConversation(id).messages.map(({ cli }) => cli), ['claude', null, 'codex', null, 'codex'])
  const last = started[2]!.turn
  assert.deepEqual([last.sessionId, last.history, last.cost], ['codex-1', null, 1])
})

test('history is sent again if the agent stopped before it did anything', async () => {
  const id = newThread()
  turns.sendMessage(id, 'Build a lobby', settings)
  started[0]!.turn.onText('Done')
  started[0]!.finish()
  await settle()
  turns.sendMessage(id, 'Now a shop', codex)
  started[1]!.turn.onSession('codex-1')
  started[1]!.fail(new Error('Usage limit reached'))
  await settle()
  turns.sendMessage(id, 'Try again', codex)
  assert.equal(started[2]!.turn.sessionId, null)
  assert.match(started[2]!.turn.history!, /Build a lobby[^]*Now a shop/)
})

test("a thread whose session is gone goes on in a new one, which knows what was said", async () => {
  const id = newThread()
  turns.sendMessage(id, 'Build a lobby', settings)
  started[0]!.turn.onSession('old')
  started[0]!.turn.onPermission('edits')
  started[0]!.turn.onText('Built')
  started[0]!.turn.onUsage(2, 50)
  started[0]!.finish()
  await settle()

  turns.sendMessage(id, 'Now a shop', settings)
  assert.equal(started[1]!.turn.sessionId, 'old')
  started[1]!.fail(new LostSession('gone'))
  await settle()
  const { turn, finish } = started[2]!
  assert.deepEqual([turn.message, turn.sessionId, turn.cost], ['Now a shop', null, null])
  assert.match(turn.history!, /Build a lobby[^]*Built/)
  assert.doesNotMatch(turn.history!, /Now a shop/)
  turn.onSession('new')
  turn.onText('Added')
  turn.onUsage(1, 10)
  finish()
  await settle()

  assert.equal(turns.getConversation(id).error, null)
  assert.deepEqual(saved(id).map(([, text]) => text), ['Build a lobby', 'Built', 'Now a shop', 'Added'])
  const [thread] = db.getState().threads
  assert.deepEqual([thread!.sessionId, thread!.cost, thread!.context], ['new', 3, 10])
  assert.deepEqual(db.getPermissions(id), ['edits'])
})

test('a thread can be handed off, and that one handed off again', async () => {
  const first = newThread()
  assert.throws(() => turns.handOff(first), /nothing to hand off/)
  turns.sendMessage(first, 'Build a lobby', settings)
  const second = turns.handOff(first)
  turns.sendMessage(second, 'Now a shop', codex)
  assert.match(started[1]!.turn.history!, /Build a lobby/)
  turns.sendMessage(turns.handOff(second), 'Now a boss', settings)
  assert.match(started[2]!.turn.history!, /Build a lobby[^]*Now a shop/)
  assert.deepEqual(saved(second), [['user', 'Now a shop']])

  // The first goes on by itself, which isn't part of what the second continues.
  db.addMessage(first, 'user', 'Never mind the lobby')
  started[1]!.finish()
  await settle()
  turns.sendMessage(second, 'Make it red', settings)
  assert.match(started[3]!.turn.history!, /Build a lobby[^]*Now a shop/)
  assert.doesNotMatch(started[3]!.turn.history!, /Never mind/)
})

test('an attached thread goes along once, as far as it was then', async () => {
  const [other, id] = [newThread(), newThread()]
  db.addMessage(other, 'user', 'Build a lobby')
  db.addMessage(other, 'assistant', 'Built')
  assert.throws(() => turns.sendMessage(id, 'Hi', settings, [], [id]), /to itself/)

  turns.sendMessage(id, 'Match that lobby', settings, [], [other])
  const first = started[0]!
  assert.equal(first.turn.message, 'Match that lobby')
  assert.match(first.turn.history!, /<attached_conversation>[^]*Build a lobby[^]*Built/)
  assert.doesNotMatch(first.turn.history!, /earlier_conversation/)
  assert.deepEqual(turns.getConversation(id).messages[0]!.threads, [other])
  first.turn.onSession('session')
  first.turn.onText('Matched')
  first.finish()
  await settle()

  // The session has it now.
  db.addMessage(other, 'user', 'Never mind the lobby')
  turns.sendMessage(id, 'Thanks', settings)
  assert.deepEqual([started[1]!.turn.sessionId, started[1]!.turn.history], ['session', null])
  started[1]!.turn.onText('Welcome')
  started[1]!.finish()
  await settle()

  // Another agent has its own session, so it needs both.
  turns.sendMessage(id, 'Now a shop', codex)
  assert.match(started[2]!.turn.history!, /<earlier_conversation>[^]*Match that lobby[^]*<attached_conversation>[^]*Build a lobby/)
  assert.doesNotMatch(started[2]!.turn.history!, /Never mind/)
})

test('an attached thread goes along again if the turn it was sent with had no reply, and the session stays', async () => {
  const [other, id] = [newThread(), newThread()]
  db.addMessage(other, 'user', 'Build a lobby')
  turns.sendMessage(id, 'Hi', settings)
  started[0]!.turn.onSession('session')
  started[0]!.turn.onText('Hello')
  started[0]!.finish()
  await settle()
  turns.sendMessage(id, 'Match that lobby', settings, [], [other])
  started[1]!.fail(new Error('Offline'))
  await settle()
  turns.sendMessage(id, 'Try again', settings)
  assert.equal(started[2]!.turn.sessionId, 'session')
  assert.match(started[2]!.turn.history!, /Build a lobby/)
})

test('a thread is named after its first message, then by its CLI, but never over a rename', () => {
  const title = (id: string) => db.getState().threads.find((thread) => thread.id === id)?.title
  const [kept, renamed] = [newThread(), newThread()]
  turns.sendMessage(kept, 'Build a\n lobby', settings)
  assert.equal(title(kept), 'Build a lobby')
  started[0]!.turn.onTitle('Lobby building')
  assert.equal(title(kept), 'Lobby building')

  turns.sendMessage(renamed, 'Build a shop', settings)
  db.renameThread(renamed, 'Shop')
  started[1]!.turn.onTitle('Shop building')
  assert.equal(title(renamed), 'Shop')
})

test('older threads without a title get one from their first message', () => {
  const [used, empty] = [newThread(), newThread()]
  db.addMessage(used, 'user', 'Build a lobby')
  db.addMessage(used, 'assistant', 'Done')
  createTurns(db, async () => {}, () => {}, () => [], () => null, async () => [])
  const titles = Object.fromEntries(db.getState().threads.map(({ id, title }) => [id, title]))
  assert.deepEqual([titles[used], titles[empty]], ['Build a lobby', 'New thread'])
})

test("a message that can't be saved whole isn't saved at all, so it can be sent again", () => {
  const id = newThread()
  const { renameThread } = db
  db.renameThread = () => { throw new Error('disk is full') }
  assert.throws(() => turns.sendMessage(id, 'Hello', { ...settings, cli: 'codex' }), /disk is full/)
  assert.deepEqual([saved(id), db.getState().threads[0]!.cli, turns.getConversation(id).draft, started.length], [[], 'claude', null, 0])
  db.renameThread = renameThread
  const { getPermissions } = db
  db.getPermissions = () => { throw new Error('locked') }
  assert.throws(() => turns.sendMessage(id, 'Hello', settings), /locked/)
  assert.deepEqual(saved(id), [])
  db.getPermissions = getPermissions
  turns.sendMessage(id, 'Hello', settings)
  assert.deepEqual([saved(id), started.length], [[['user', 'Hello']], 1])
})

test("a turn starts and ends even if the window can't be told", async (t) => {
  t.mock.method(console, 'error', () => {})
  events.push = () => { throw new Error('locked') }
  const id = newThread()
  turns.sendMessage(id, 'Hello', settings)
  started[0]!.turn.onText('Hi')
  started[0]!.finish()
  await settle()
  assert.deepEqual([saved(id), turns.getConversation(id).draft, turns.getState().working], [[['user', 'Hello'], ['assistant', 'Hi']], null, {}])
})

test('a long first message is cut after a whole word', () => {
  assert.equal(titleFrom('Make the lobby bigger and add twelve spawn points around the fountain'), 'Make the lobby bigger and add twelve spawn points around…')
  assert.equal(titleFrom('x'.repeat(70)), `${'x'.repeat(60)}…`)
  assert.equal(titleFrom(' '), 'New thread')
})

test("a turn knows its own place's current Studio, and no other", () => {
  db.createGroup('Tycoon', null, '7')
  const [obby, tycoon] = db.getState().groups
  places = [
    { placeId: null, name: 'obby', studioId: 'file' },
    { placeId: '8', name: 'Tycoon', studioId: 'other' },
    { placeId: '7', name: 'Renamed online', studioId: 'first' },
  ]
  turns.sendMessage(db.createThread(obby!.id), 'Hello', settings)
  turns.sendMessage(db.createThread(tycoon!.id), 'Hello', settings)
  const [local, published] = started.map(({ turn }) => turn.getPlace)
  assert.equal(local!()?.studioId, 'file')
  assert.equal(published!()?.studioId, 'first')
  places = [{ placeId: null, name: 'Obby', studioId: 'another' }, { ...places[2]!, studioId: 'reopened' }]
  // It has the same name, but could be another file.
  assert.equal(local!(), null)
  assert.equal(published!()?.studioId, 'reopened')
})

test('a local file in a new Studio window is only used once the user says so', async () => {
  const id = newThread()
  const window = (studioId: string): Place => ({ placeId: null, name: 'Obby', studioId })
  const send = async (answer?: Answer) => {
    turns.sendMessage(id, 'Hello', settings)
    const [approval] = turns.getConversation(id).approvals
    assert.equal(approval !== undefined, answer !== undefined)
    if (answer) turns.answerApproval(id, approval!.id, answer)
    await settle()
    const { turn, finish } = started.at(-1)!
    const used = turn.getPlace()?.studioId
    finish()
    await settle()
    return used
  }
  // Nothing says which of two is meant.
  places = [window('a'), window('b')]
  assert.equal(await send(), undefined)
  places = [window('a')]
  assert.equal(await send(), 'a')
  places = [window('b'), window('a')]
  assert.equal(await send(), undefined)
  places = [window('a')]
  assert.equal(await send(), 'a')
  places = [window('b')]
  assert.equal(await send('deny'), undefined)
  assert.equal(await send('allow'), 'b')
  assert.equal(await send(), 'b')
  start()
  assert.equal(await send(), 'b')
  places = [window('d')]
  start()
  assert.equal(await send('deny'), undefined)

  places = [window('c')]
  const before = started.length
  turns.sendMessage(id, 'Hello', settings)
  turns.stopTurn(id)
  await settle()
  assert.equal(started.length, before)
  assert.equal(turns.getConversation(id).draft, null)
})

/** Has a new thread's agent give out a task. */
async function giveTask(task = { agent: 'codex' as const, model: null, task: 'Review it' }, call = going) {
  const parent = newThread()
  turns.setAccess(parent, 'auto')
  turns.sendMessage(parent, 'Have Codex review it', settings)
  const asking = started[0]!
  const reply = asking.turn.delegate!(task, call)
  // Whoever awaits it later still hears of it.
  reply.catch(() => {})
  await settle()
  const child = db.getState().threads.find(({ parentId }) => parentId === parent)
  return { parent, asking, reply, child, doing: started[1] }
}

test("another agent does a task in its own thread, with the same access, and its last words come back", async () => {
  const { parent, asking, reply, child, doing } = await giveTask()
  const { turn, finish } = doing!
  assert.deepEqual([turn.cli, turn.model, turn.effort, turn.access, turn.message, turn.history, turn.folder], ['codex', 'gpt-7', 'medium', 'auto', 'Review it', null, obby])
  assert.equal(turn.delegate, null)
  assert.equal(child!.title, 'Review it')
  await assert.rejects(asking.turn.delegate!({ agent: 'claude', model: null, task: 'Too' }, going), /still working for you/)
  turn.onText('Looking')
  turn.onText('It is fine')
  finish()
  assert.equal(await reply, 'It is fine')
  assert.deepEqual(saved(parent), [['user', 'Have Codex review it']])

  // The next can go out now. Its own CLI keeps its model.
  const next = asking.turn.delegate!({ agent: 'claude', model: null, task: 'Too' }, going)
  await settle()
  assert.equal(started[2]!.turn.model, settings.model)
  started[2]!.finish()
  assert.match(await next, /without a reply/)
})

test('a task that fails or is stopped says so, with what was written', async () => {
  const { asking, reply, child, doing } = await giveTask()
  doing!.turn.onText('Halfway')
  doing!.fail(new Error('Usage limit reached'))
  await assert.rejects(reply, /Usage limit reached[^]*Halfway/)
  const next = asking.turn.delegate!({ agent: 'codex', model: null, task: 'Again' }, going)
  await settle()
  const again = db.getState().threads.find(({ title }) => title === 'Again')!
  assert.notEqual(again.id, child!.id)
  turns.stopTurn(again.id)
  started[2]!.finish()
  await assert.rejects(next, /user stopped it/)
  assert.equal(asking.turn.stop.aborted, false)
})

test("a task ends with the turn that's waiting for it", async () => {
  const { parent, asking, reply, doing } = await giveTask()
  turns.stopTurn(parent)
  assert.equal(doing!.turn.stop.aborted, true)
  doing!.finish()
  await assert.rejects(reply)
  asking.finish()
  await settle()
  await assert.rejects(asking.turn.delegate!({ agent: 'codex', model: null, task: 'Late' }, going), /over/)

  turns.sendMessage(parent, 'Again', settings)
  const { turn, finish } = started[2]!
  const second = turn.delegate!({ agent: 'codex', model: null, task: 'More' }, going)
  second.catch(() => {})
  await settle()
  finish()
  await settle()
  assert.equal(started[3]!.turn.stop.aborted, true)
  started[3]!.finish()
  await assert.rejects(second)
})

test("no thread is made for a model that isn't there, or a turn that ended meanwhile", async () => {
  const { reply, child, asking } = await giveTask({ agent: 'codex', model: 'GPT-9', task: 'Review it' } as never)
  await assert.rejects(reply, /doesn't have GPT-9. It has GPT-7 Old, GPT-7/)
  assert.equal(child, undefined)
  const late = asking.turn.delegate!({ agent: 'codex', model: null, task: 'Late' }, going)
  asking.finish()
  await assert.rejects(late, /over/)
  assert.equal(db.getState().threads.length, 1)
})

test('cancelling a task stops only its thread, and the next one starts once it has ended', async () => {
  const call = new AbortController()
  const { asking, reply, child, doing } = await giveTask(undefined, call.signal)
  doing!.turn.onDelta('Half')
  call.abort()
  assert.deepEqual([doing!.turn.stop.aborted, asking.turn.stop.aborted], [true, false])
  const next = asking.turn.delegate!({ agent: 'codex', model: null, task: 'Instead' }, going)
  await settle()
  assert.equal(started.length, 2)
  doing!.finish()
  await assert.rejects(reply, /cancelled/)
  await settle()
  assert.deepEqual(saved(child!.id), [['user', 'Review it'], ['assistant', 'Half']])
  assert.equal(started[2]!.turn.message, 'Instead')
  started[2]!.turn.onText('Done')
  started[2]!.finish()
  assert.equal(await next, 'Done')
})

test('a task cancelled before it starts gets no thread', async () => {
  const call = new AbortController()
  const parent = newThread()
  turns.sendMessage(parent, 'Go', settings)
  const reply = started[0]!.turn.delegate!({ agent: 'codex', model: null, task: 'Review it' }, call.signal)
  call.abort()
  await assert.rejects(reply, /cancelled/)
  assert.equal(started.length, 1)
  assert.equal(db.getState().threads.length, 1)
})

test('a task can use the Blender of the thread that waits for it, but no one else can', async () => {
  const { asking, doing } = await giveTask()
  const other = newThread()
  turns.sendMessage(other, 'Other', settings)
  assert.equal(asking.turn.takeBlender(), true)
  assert.equal(doing!.turn.takeBlender(), true)
  assert.equal(started[2]!.turn.takeBlender(), false)
  doing!.finish()
  await settle()
  assert.equal(started[2]!.turn.takeBlender(), false)
  assert.equal(asking.turn.takeBlender(), true)
})

test('one thread has Blender at a time, until its turn ends', async () => {
  const [one, two] = [newThread(), newThread()]
  turns.sendMessage(one, 'One', settings)
  turns.sendMessage(two, 'Two', settings)
  const [first, second] = started
  assert.equal(first!.turn.takeBlender(), true)
  assert.equal(first!.turn.takeBlender(), true)
  assert.equal(second!.turn.takeBlender(), false)
  first!.fail(new Error('Usage limit reached'))
  await settle()
  assert.equal(second!.turn.takeBlender(), true)
  turns.sendMessage(one, 'Again', settings)
  assert.equal(started[2]!.turn.takeBlender(), false)
})

test('the state says which Studio window and which tools each working thread uses', async () => {
  const [one, two] = [newThread(), newThread()]
  places = [{ placeId: null, name: 'Obby', studioId: 'a' }]
  turns.sendMessage(one, 'One', settings)
  turns.sendMessage(two, 'Two', settings)
  const using = () => {
    const { inStudio, usingStudio, usingBlender } = turns.getState()
    return { inStudio, usingStudio, usingBlender }
  }
  assert.deepEqual(using(), { inStudio: { [one]: 'a', [two]: 'a' }, usingStudio: [], usingBlender: null })
  const { turn, finish } = started[0]!
  const before = events.length
  for (let i = 0; i < 2; i++) {
    turn.onStudio()
    turn.takeBlender()
  }
  assert.deepEqual(using(), { inStudio: { [one]: 'a', [two]: 'a' }, usingStudio: [one], usingBlender: one })
  // Only news is told.
  assert.equal(events.length, before + 2)
  finish()
  await settle()
  turn.onStudio()
  assert.deepEqual(using(), { inStudio: { [two]: 'a' }, usingStudio: [], usingBlender: null })
  places = []
  assert.deepEqual(using().inStudio, {})
})

test('a failed turn keeps the text it wrote, and the next message clears the error', async () => {
  const id = newThread()
  turns.sendMessage(id, 'Build a lobby', settings)
  started[0]!.turn.onDelta('Starting with')
  started[0]!.fail(new Error('Usage limit reached'))
  await settle()

  assert.deepEqual(saved(id), [['user', 'Build a lobby'], ['assistant', 'Starting with']])
  assert.equal(turns.getConversation(id).error, 'Usage limit reached')
  assert.equal(turns.getConversation(id).draft, null)
  turns.sendMessage(id, 'Try again', settings)
  assert.equal(turns.getConversation(id).error, null)
})

test("a turn whose last words can't be saved still ends, and gives Blender back", async (t) => {
  const [one, two] = [newThread(), newThread()]
  turns.sendMessage(one, 'One', settings)
  const { turn, finish } = started[0]!
  turn.takeBlender()
  turn.onDelta('Almost')
  t.mock.method(db, 'addMessage', () => {
    throw new Error('disk is full')
  })
  finish()
  await settle()
  t.mock.restoreAll()

  assert.deepEqual(turns.getState().working, {})
  assert.match(turns.getConversation(one).error!, /disk is full/)
  // A late call must not take it for good.
  assert.equal(turn.takeBlender(), false)
  turns.sendMessage(two, 'Two', settings)
  assert.equal(started[1]!.turn.takeBlender(), true)
  turns.sendMessage(one, 'Again', settings)
})

test('images are saved and sent, even without text', () => {
  const id = newThread()
  const image = { type: 'image/png', data: new Uint8Array([1]) }
  turns.sendMessage(id, ' ', settings, [image])
  assert.deepEqual(started[0]!.turn.images, [image])
  assert.equal(started[0]!.turn.message, '')
  assert.equal(turns.getConversation(id).messages[0]?.images.length, 1)
})

test('threads work side by side without mixing', async () => {
  const [one, two] = [newThread(), newThread()]
  turns.sendMessage(one, 'One', settings)
  turns.sendMessage(two, 'Two', settings)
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
  turns.sendMessage(id, 'Hello', settings)
  assert.equal(db.getState().threads[0]?.settledAt, null)
})

test('a message that cannot be sent is refused and not saved', () => {
  const id = newThread()
  assert.throws(() => turns.sendMessage(id, '  ', settings))
  assert.throws(() => turns.sendMessage('missing', 'Hello', settings))
  turns.sendMessage(id, 'Hello', settings)
  assert.throws(() => turns.sendMessage(id, 'Hello again', settings), /still working/)
  assert.deepEqual(saved(id), [['user', 'Hello']])
  assert.equal(started.length, 1)
})

test("access is a thread's own, starts at full, and can't change while it works", async () => {
  const [one, two] = [newThread(), newThread()]
  turns.setAccess(one, 'ask')
  assert.throws(() => turns.setAccess(one, 'everything' as Access), /access/)
  turns.sendMessage(one, 'Hi', settings)
  turns.sendMessage(two, 'Hi', settings)
  assert.deepEqual(started.map(({ turn }) => turn.access), ['ask', 'full'])
  assert.throws(() => turns.setAccess(one, 'full'), /Stop this thread/)
  started[0]!.finish()
  await settle()
  turns.setAccess(one, 'auto')
  turns.sendMessage(one, 'Again', settings)
  assert.equal(started[2]!.turn.access, 'auto')
  const next = turns.handOff(one)
  assert.equal(db.getState().threads.find(({ id }) => id === next)?.access, 'auto')
})

test('approvals wait for their own answer, and stop waiting when they no longer matter', async () => {
  const id = newThread()
  turns.sendMessage(id, 'Build a lobby', settings)
  const { turn, finish } = started[0]!
  const waiting = () => turns.getConversation(id).approvals
  const cancel = new AbortController()
  const first = turn.onApproval({ title: 'Run', detail: 'npm test', always: null }, cancel.signal)
  const second = turn.onApproval({ title: 'Edit', detail: 'a.lua', always: null }, new AbortController().signal)
  assert.deepEqual(waiting().map(({ title }) => title), ['Run', 'Edit'])
  assert.doesNotThrow(() => structuredClone(turns.getConversation(id)))

  turns.answerApproval(id, waiting()[1]!.id, 'allow')
  assert.equal(await second, 'allow')
  cancel.abort()
  assert.equal(await first, 'deny')
  assert.deepEqual(waiting(), [])

  void turn.onApproval({ title: 'Late', detail: '', always: null }, new AbortController().signal)
  finish()
  await settle()
  assert.deepEqual(waiting(), [])
})

test('only a known answer counts', () => {
  const id = newThread()
  turns.sendMessage(id, 'Hello', settings)
  void started[0]!.turn.onApproval({ title: 'Run?', detail: 'x', always: null }, new AbortController().signal)
  const [approval] = turns.getConversation(id).approvals
  assert.throws(() => turns.answerApproval(id, approval!.id, undefined as unknown as Answer), /answer/)
  assert.equal(turns.getConversation(id).approvals.length, 1)
})

test('the state says which threads need an answer, until the last one is given', async () => {
  const [one, two] = [newThread(), newThread()]
  turns.sendMessage(one, 'One', settings)
  turns.sendMessage(two, 'Two', settings)
  assert.deepEqual(turns.getState().needsYou, [])
  const request = { title: 'Run', detail: 'npm test', always: null }
  void started[0]!.turn.onApproval(request, new AbortController().signal)
  void started[0]!.turn.onApproval(request, new AbortController().signal)
  // Without a draft, so the sidebar loads the state again.
  assert.deepEqual(events.at(-1), { threadId: one })
  assert.deepEqual(turns.getState().needsYou, [one])

  const answerNext = () => turns.answerApproval(one, turns.getConversation(one).approvals[0]!.id, 'allow')
  answerNext()
  assert.deepEqual(turns.getState().needsYou, [one])
  answerNext()
  assert.deepEqual(turns.getState().needsYou, [])
  assert.deepEqual(events.at(-1), { threadId: one })

  void started[1]!.turn.onApproval(request, new AbortController().signal)
  assert.deepEqual(turns.getState().needsYou, [two])
  turns.stopTurn(two)
  assert.deepEqual(turns.getState().needsYou, [])
})

test('what is always allowed stays with its own thread', () => {
  const [one, two] = [newThread(), newThread()]
  turns.sendMessage(one, 'One', settings)
  started[0]!.turn.onPermission('edits')
  started[0]!.turn.onPermission('edits')
  assert.deepEqual(db.getPermissions(one), ['edits'])
  turns.sendMessage(two, 'Two', settings)
  assert.deepEqual(started[1]!.turn.permissions, [])
  started[0]!.finish()
  return settle().then(() => {
    turns.sendMessage(one, 'Again', settings)
    assert.deepEqual(started[2]!.turn.permissions, ['edits'])
  })
})

test('stopping ends only that turn, keeps its text and is not an error', async () => {
  const [one, two] = [newThread(), newThread()]
  turns.sendMessage(one, 'One', settings)
  turns.sendMessage(two, 'Two', settings)
  const { turn, fail } = started[0]!
  turn.onDelta('Half a')
  const approval = turn.onApproval({ title: 'Run', detail: 'npm test', always: null }, new AbortController().signal)

  turns.stopTurn(one)
  assert.equal(turn.stop.aborted, true)
  assert.equal(started[1]!.turn.stop.aborted, false)
  assert.equal(await approval, 'deny')
  fail(new Error('Interrupted'))
  await settle()
  assert.deepEqual(saved(one), [['user', 'One'], ['assistant', 'Half a']])
  assert.deepEqual([turns.getConversation(one).draft, turns.getConversation(one).error], [null, null])
  assert.equal(turns.getConversation(two).draft, '')

  turns.stopTurn(one)
  turns.sendMessage(one, 'Again', settings)
  assert.equal(started[2]!.turn.stop.aborted, false)
})

test('stopping everything waits until each thread has saved its text', async () => {
  const [one, two] = [newThread(), newThread()]
  turns.sendMessage(one, 'One', settings)
  turns.sendMessage(two, 'Two', settings)
  started[0]!.turn.onDelta('Half a')
  started[1]!.turn.onDelta('Half b')
  let stopped = false
  const stopping = turns.stopAll().then(() => (stopped = true))
  assert.deepEqual(started.map(({ turn }) => turn.stop.aborted), [true, true])
  started[0]!.fail(new Error('Interrupted'))
  await settle()
  assert.equal(stopped, false)
  started[1]!.finish()
  await stopping
  assert.deepEqual(saved(one), [['user', 'One'], ['assistant', 'Half a']])
  assert.deepEqual(saved(two), [['user', 'Two'], ['assistant', 'Half b']])
  await turns.stopAll()
})

test('a working thread has to be stopped before it can be settled', async () => {
  const id = newThread()
  turns.sendMessage(id, 'Hello', settings)
  assert.throws(() => turns.setSettled(id, true), /Stop this thread/)
  started[0]!.finish()
  await settle()
  turns.setSettled(id, true)
  assert.notEqual(db.getState().threads[0]?.settledAt, null)
})

test('the state says which threads are working and since when', async () => {
  const [one, two] = [newThread(), newThread()]
  assert.deepEqual(turns.getState().working, {})
  turns.sendMessage(one, 'One', settings)
  turns.sendMessage(two, 'Two', settings)
  assert.deepEqual(Object.keys(turns.getState().working).sort(), [one, two].sort())
  assert.equal(typeof turns.getState().working[one], 'number')
  started[0]!.finish()
  started[1]!.fail(new Error('No'))
  await settle()
  assert.deepEqual(turns.getState().working, {})
})

import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, test } from 'node:test'
import { isListed } from '../shared.ts'
import { folderName, openDb, type Db } from './db.ts'

let dir: string
let db: Db

const open = () => openDb(path.join(dir, 'test.db'), path.join(dir, 'Lemonade'))

function restart(): void {
  db.close()
  db = open()
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  db = open()
})

afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true })
})

function firstGroup() {
  const group = db.getState().groups[0]
  assert(group)
  return group
}

test('only a folder of its own is made for a group, and only once', () => {
  const picked = path.join(dir, 'picked')
  db.createGroup('Obby', picked)
  assert.equal(existsSync(picked), false)
  db.createGroup('Shop', null)
  const { folder } = db.getState().groups[1]!
  assert.equal(existsSync(folder), true)
  rmSync(folder, { recursive: true })
  restart()
  assert.equal(existsSync(folder), false)
})

test('groups and threads survive a restart, renames and settling included', () => {
  db.createGroup('Obby', 'D:\\obby')
  const group = firstGroup()
  const kept = db.createThread(group.id)
  const settled = db.createThread(group.id)
  db.renameGroup(group.id, 'Mega Obby')
  db.renameThread(kept, 'Build the lobby')
  db.setSettled(settled, true)
  const before = db.getState()

  restart()

  const after = db.getState()
  assert.deepEqual(after, before)
  assert.equal(firstGroup().name, 'Mega Obby')
  assert.equal(firstGroup().folder, 'D:\\obby')
  assert.equal(after.threads.find((thread) => thread.id === kept)?.title, 'Build the lobby')
  assert.equal(typeof after.threads.find((thread) => thread.id === settled)?.settledAt, 'number')
})

test('unsettling survives a restart', () => {
  db.createGroup('Obby', null)
  const id = db.createThread(firstGroup().id)
  db.setSettled(id, true)
  db.setSettled(id, false)
  restart()
  assert.equal(db.getState().threads[0]?.settledAt, null)
})

test("a thread's messages and session survive a restart", () => {
  db.createGroup('Obby', null)
  const id = db.createThread(firstGroup().id)
  const other = db.createThread(firstGroup().id)
  db.setSession(id, 'session-1')
  db.addMessage(id, 'user', 'Build a lobby')
  db.addMessage(other, 'user', 'Fix the shop')
  db.addMessage(id, 'assistant', 'Done.\n\nIt has 4 spawns 🍋')

  restart()

  const saved = db.getMessages(id).map(({ role, text }) => [role, text])
  assert.deepEqual(saved, [
    ['user', 'Build a lobby'],
    ['assistant', 'Done.\n\nIt has 4 spawns 🍋'],
  ])
  assert.equal(db.getMessages(other).length, 1)
  const sessions = new Map(db.getState().threads.map((thread) => [thread.id, thread.sessionId]))
  assert.equal(sessions.get(id), 'session-1')
  assert.equal(sessions.get(other), null)
})

test("a thread's changes survive a restart, in order", () => {
  db.createGroup('Obby', null)
  const id = db.createThread(firstGroup().id)
  const other = db.createThread(firstGroup().id)
  const change = { file: 'a.lua', inStudio: false, added: 1, removed: 0, lines: ['+one'] }
  db.addChange(id, change)
  db.addChange(id, { ...change, file: 'game.Jump', inStudio: true })
  restart()
  assert.deepEqual(db.getChanges(id), [
    { ...change, id: 1 },
    { ...change, id: 2, file: 'game.Jump', inStudio: true },
  ])
  assert.deepEqual(db.getChanges(other), [])
  assert.deepEqual(db.getState().threads.map(t => t.editCount), [0, 2])
})

test("a message's images survive a restart, in order", () => {
  db.createGroup('Obby', null)
  const id = db.createThread(firstGroup().id)
  db.addMessage(id, 'user', '', [
    { type: 'image/png', data: new Uint8Array([1, 2]) },
    { type: 'image/webp', data: new Uint8Array([3]) },
  ])
  db.addMessage(id, 'assistant', 'Two images')

  restart()

  const [sent, reply] = db.getMessages(id)
  const images = sent!.images.map((image) => db.getImage(image))
  assert.deepEqual(images.map(({ type, data }) => [type, [...data]]), [['image/png', [1, 2]], ['image/webp', [3]]])
  assert.deepEqual(reply!.images, [])
  assert.throws(() => db.getImage(99))
})

test('a message marks its thread as active', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  db.createGroup('Obby', null)
  const id = db.createThread(firstGroup().id)
  assert.equal(db.getState().threads[0]?.activeAt, 1000)
  t.mock.timers.setTime(5000)
  db.addMessage(id, 'user', 'Build a lobby')
  restart()
  assert.equal(db.getState().threads[0]?.activeAt, 5000)
})

test('a database from before activity was saved still opens', () => {
  db.createGroup('Obby', null)
  const id = db.createThread(firstGroup().id)
  db.addMessage(id, 'user', 'Hi')
  db.addMessage(id, 'assistant', 'Hello')
  db.close()
  const old = new DatabaseSync(path.join(dir, 'test.db'))
  for (const column of ['access', 'activeAt', 'cost', 'context', 'position', 'parentId']) old.exec(`ALTER TABLE threads DROP COLUMN ${column}`)
  old.exec('ALTER TABLE messages DROP COLUMN worked')
  old.exec('ALTER TABLE messages DROP COLUMN cli')
  old.exec('ALTER TABLE groups DROP COLUMN pinned')
  old.exec('ALTER TABLE groups DROP COLUMN studioId')
  old.close()
  db = open()
  assert.equal(db.getStudio(firstGroup().id), null)
  db.setStudio(firstGroup().id, 'a')
  assert.equal(db.getStudio(firstGroup().id), 'a')
  assert.equal(firstGroup().pinned, false)
  assert.equal(db.getState().threads[0]?.activeAt, null)
  assert.equal(db.getState().threads[0]?.parentId, null)
  assert.deepEqual(db.getMessages(id).map(({ cli }) => cli), ['claude', null])
  db.addMessage(id, 'user', 'Hello')
  assert.equal(typeof db.getState().threads[0]?.activeAt, 'number')
  assert.equal(db.getMessages(id)[0]?.worked, null)
  db.setUsage(id, 0.5, 9)
  db.setUsage(id, null, 12)
  restart()
  assert.deepEqual([db.getState().threads[0]?.cost, db.getState().threads[0]?.context], [0.5, 12])
})

test('a thread remembers which one started it', () => {
  const group = db.createGroup('Obby', null)
  const parent = db.createThread(group)
  const child = db.createThread(group, null, parent)
  restart()
  const parents = Object.fromEntries(db.getState().threads.map(({ id, parentId }) => [id, parentId]))
  assert.deepEqual(parents, { [parent]: null, [child]: parent })
})

test('moved threads keep their order, and new ones still go first', () => {
  const obby = db.createGroup('Obby', null)
  const shop = db.createGroup('Shop', null)
  const a = db.createThread(obby)
  const other = db.createThread(shop)
  const b = db.createThread(obby)
  const c = db.createThread(obby)
  const order = () => db.getState().threads.map((thread) => thread.id)
  assert.deepEqual(order(), [c, b, other, a])
  db.moveThread(a, c)
  assert.deepEqual(order(), [a, c, other, b])
  db.moveThread(a, null)
  db.moveThread(b, c)
  db.moveThread(b, b)
  restart()
  assert.deepEqual(order(), [b, c, other, a])
  const d = db.createThread(obby)
  assert.deepEqual(order(), [d, b, c, other, a])
  assert.throws(() => db.moveThread(a, other))
  assert.throws(() => db.moveThread('missing', null))
  assert.deepEqual(order(), [d, b, c, other, a])
})

test('a group is listed while it has an active thread or is pinned', () => {
  const id = db.createGroup('Obby', null)
  const other = db.createGroup('Shop', null)
  db.createThread(other)
  const listed = () => isListed(firstGroup(), db.getState().threads)
  assert.equal(listed(), false)
  const thread = db.createThread(id)
  assert.equal(listed(), true)
  db.setSettled(thread, true)
  assert.equal(listed(), false)
  db.setPinned(id, true)
  restart()
  assert.equal(listed(), true)
  db.setPinned(id, false)
  assert.equal(listed(), false)
})

test('groups with the same name get separate default folders', () => {
  db.createGroup('Obby', null)
  db.createGroup('obby', null)
  db.createGroup('Obby', null)
  const folders = db.getState().groups.map((group) => path.basename(group.folder))
  assert.deepEqual(folders, ['Obby', 'obby 2', 'Obby 3'])
})

test('a group keeps its place, and a place has one group', () => {
  db.createGroup('Obby', null, '97732181471990')
  restart()
  assert.equal(firstGroup().placeId, '97732181471990')
  assert.throws(() => db.createGroup('Obby again', null, '97732181471990'))
  db.createGroup('Lobby', null)
  db.createGroup('Shop', null)
  assert.equal(db.getState().groups.length, 3)
})

test('a picked folder is told apart from places and groups, also in a database from before that was saved', () => {
  db.createGroup('my-game', 'D:\\my-game')
  db.createGroup('Obby', null)
  db.createGroup('Shop', 'D:\\shop', '123')
  const picked = () => db.getState().groups.map((group) => group.picked)
  assert.deepEqual(picked(), [true, false, false])
  db.close()
  const old = new DatabaseSync(path.join(dir, 'test.db'))
  old.exec('ALTER TABLE groups DROP COLUMN picked')
  old.close()
  db = open()
  assert.deepEqual(picked(), [true, false, false])
})

test('an upgrade that is cut short starts over the next time', (t) => {
  db.createGroup('Obby', null)
  const id = db.createThread(firstGroup().id)
  db.addMessage(id, 'user', 'Hi')
  db.close()
  const change = (...statements: string[]) => {
    const old = new DatabaseSync(path.join(dir, 'test.db'))
    for (const statement of statements) old.exec(statement)
    old.close()
  }
  change('ALTER TABLE messages DROP COLUMN cli', "CREATE TRIGGER broken BEFORE UPDATE ON messages BEGIN SELECT raise(ABORT, 'disk is full'); END")
  const exec = t.mock.method(DatabaseSync.prototype, 'exec')
  assert.throws(open, /disk is full/)
  // Lemonade would have ended here, which closes it too.
  ;(exec.mock.calls.at(-1)!.this as DatabaseSync).close()
  exec.mock.restore()
  change('DROP TRIGGER broken')
  db = open()
  assert.equal(db.getMessages(id)[0]?.cli, 'claude')
})

test('bad input is refused instead of saved', () => {
  db.createGroup('Obby', null)
  const id = db.createThread(firstGroup().id)
  assert.throws(() => db.createGroup('  ', null))
  assert.throws(() => db.renameThread(id, ' '))
  assert.throws(() => db.renameThread('missing', 'Name'))
  assert.throws(() => db.createThread('missing'))
  assert.throws(() => db.addMessage('missing', 'user', 'Hello'))
  assert.equal(db.getState().threads.length, 1)
  assert.equal(db.getState().threads[0]?.title, 'New thread')
})

test('place names become safe Windows folder names', () => {
  assert.equal(folderName('[UPDATE] Tycoon: 2/3?'), '[UPDATE] Tycoon 2 3')
  assert.equal(folderName('..\\..\\Windows'), '.. .. Windows')
  assert.equal(folderName('...'), 'Untitled')
  assert.equal(folderName('CON'), '_CON')
})

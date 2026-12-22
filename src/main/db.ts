import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { findByFolder, type Access, type Change, type Cli, type Group, type Image, type Message, type State, type Step, type StepDetails, type Thread } from '../shared.ts'
import type { StepReport } from './steps.ts'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    folder TEXT NOT NULL,
    placeId TEXT UNIQUE,
    pinned INTEGER NOT NULL DEFAULT 0,
    studioId TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    groupId TEXT NOT NULL REFERENCES groups(id),
    title TEXT NOT NULL,
    cli TEXT NOT NULL,
    sessionId TEXT,
    access TEXT NOT NULL DEFAULT 'ask',
    settledAt INTEGER,
    activeAt INTEGER,
    cost REAL,
    context INTEGER,
    position INTEGER,
    continuesId TEXT REFERENCES threads(id),
    earlierCost REAL NOT NULL DEFAULT 0,
    parentId TEXT REFERENCES threads(id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY,
    threadId TEXT NOT NULL REFERENCES threads(id),
    role TEXT NOT NULL,
    text TEXT NOT NULL,
    worked INTEGER,
    cli TEXT,
    threads TEXT NOT NULL DEFAULT '[]'
  ) STRICT;
  CREATE TABLE IF NOT EXISTS images (
    id INTEGER PRIMARY KEY,
    messageId INTEGER NOT NULL REFERENCES messages(id),
    type TEXT NOT NULL,
    data BLOB NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS permissions (
    threadId TEXT NOT NULL REFERENCES threads(id),
    permission TEXT NOT NULL,
    PRIMARY KEY (threadId, permission)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS changes (
    id INTEGER PRIMARY KEY,
    threadId TEXT NOT NULL REFERENCES threads(id),
    change TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS steps (
    id INTEGER PRIMARY KEY,
    threadId TEXT NOT NULL REFERENCES threads(id),
    messageId INTEGER NOT NULL REFERENCES messages(id),
    kind TEXT NOT NULL,
    subject TEXT NOT NULL,
    state TEXT NOT NULL,
    detail TEXT,
    output TEXT
  ) STRICT;
  CREATE INDEX IF NOT EXISTS stepsByThread ON steps(threadId);
  CREATE INDEX IF NOT EXISTS changesByThread ON changes(threadId);
  CREATE INDEX IF NOT EXISTS messagesByThread ON messages(threadId);
  CREATE INDEX IF NOT EXISTS imagesByMessage ON images(messageId);
`

/** What a thread is called until its first message. */
export const NEW_THREAD = 'New thread'

export type Db = ReturnType<typeof openDb>

/** `defaultRoot` is where groups without a chosen folder get one. */
export function openDb(file: string, defaultRoot: string) {
  const sql = new DatabaseSync(file)

  /** Saves all of what `work` does, or none of it if it fails. Within another, it's part of that one. */
  function together<T>(work: () => T): T {
    if (sql.isTransaction) return work()
    sql.exec('BEGIN')
    try {
      const result = work()
      sql.exec('COMMIT')
      return result
    } catch (error) {
      // SQLite may have undone it already, such as when the disk is full.
      if (sql.isTransaction) sql.exec('ROLLBACK')
      throw error
    }
  }

  sql.exec(SCHEMA)
  // Databases made before these columns existed. Ending halfway, what fills them would be left out for good.
  together(() => {
    for (const [table, added] of [
      ['groups', ['pinned INTEGER NOT NULL DEFAULT 0', 'studioId TEXT']],
      ['threads', ["access TEXT NOT NULL DEFAULT 'ask'", 'activeAt INTEGER', 'cost REAL', 'context INTEGER', 'position INTEGER', 'continuesId TEXT REFERENCES threads(id)', 'earlierCost REAL NOT NULL DEFAULT 0', 'parentId TEXT REFERENCES threads(id)']],
      ['messages', ['worked INTEGER', 'cli TEXT', "threads TEXT NOT NULL DEFAULT '[]'"]],
    ] as const) {
      const columns = sql.prepare(`PRAGMA table_info(${table})`).all().map((column) => column['name'])
      for (const column of added) {
        const name = column.split(' ')[0]!
        if (columns.includes(name)) continue
        sql.exec(`ALTER TABLE ${table} ADD COLUMN ${column}`)
        // Which CLIs a thread had before isn't known, only its last.
        if (table === 'messages' && name === 'cli') sql.exec("UPDATE messages SET cli = (SELECT cli FROM threads WHERE id = threadId) WHERE role = 'user'")
      }
    }
  })

  // Lemonade ended while these were running.
  sql.exec("UPDATE steps SET state = 'stopped' WHERE state = 'running'")

  const groups = () =>
    sql
      .prepare('SELECT id, name, folder, placeId, pinned FROM groups ORDER BY rowid')
      .all()
      .map((group) => ({ ...group, pinned: group['pinned'] === 1 }) as unknown as Group)

  /** Newest first, except where they were moved. A new thread's rowid puts it above every position. */
  const threads = () =>
    sql.prepare('SELECT threads.*, (SELECT count(*) FROM changes WHERE threadId = threads.id) AS editCount FROM threads ORDER BY coalesce(position, rowid) DESC').all() as unknown as Thread[]

  /** Two groups called "Obby" must not end up working in the same folder. */
  function defaultFolder(name: string): string {
    const all = groups()
    const base = path.join(defaultRoot, folderName(name))
    let folder = base
    for (let n = 2; findByFolder(all, folder); n++) folder = `${base} ${n}`
    return folder
  }

  function update(statement: string, value: string | number | null, id: string): void {
    if (sql.prepare(statement).run(value, id).changes === 0) throw new Error('That item no longer exists.')
  }

  return {
    close: () => sql.close(),

    together,

    getState: (): Pick<State, 'groups' | 'threads'> => ({
      groups: groups(),
      threads: threads(),
    }),

    /** A folder has one group, so opening it again gives the ID of the group it has. */
    createGroup(name: string, folder: string | null, placeId: string | null = null): string {
      const existing = folder !== null && findByFolder(groups(), folder)
      if (existing) return existing.id
      const id = randomUUID()
      const title = required(name)
      const own = folder ?? defaultFolder(title)
      // Only now. Later, a missing folder was moved, and an empty one in its place would mislead agents.
      if (folder === null) mkdirSync(own, { recursive: true })
      sql
        .prepare('INSERT INTO groups (id, name, folder, placeId) VALUES (?, ?, ?, ?)')
        .run(id, title, own, placeId)
      return id
    },

    renameGroup: (id: string, name: string) => update('UPDATE groups SET name = ? WHERE id = ?', required(name), id),

    setFolder: (id: string, folder: string) => update('UPDATE groups SET folder = ? WHERE id = ?', folder, id),

    setPinned: (id: string, pinned: boolean) =>
      update('UPDATE groups SET pinned = ? WHERE id = ?', pinned ? 1 : 0, id),

    /** The Studio window a group last used. Null before its first. */
    getStudio: (id: string): string | null => (sql.prepare('SELECT studioId FROM groups WHERE id = ?').get(id)?.['studioId'] ?? null) as string | null,

    setStudio: (id: string, studioId: string) => update('UPDATE groups SET studioId = ? WHERE id = ?', studioId, id),

    /** Has full access until that's changed. `continuesId` is the thread it's handed off from, and `parentId` the one whose agent started it, if any. */
    createThread(groupId: string, continuesId: string | null = null, parentId: string | null = null): string {
      const id = randomUUID()
      sql
        .prepare("INSERT INTO threads (id, groupId, title, cli, access, activeAt, continuesId, parentId) VALUES (?, ?, ?, 'claude', 'full', ?, ?, ?)")
        .run(id, groupId, NEW_THREAD, Date.now(), continuesId, parentId)
      return id
    },

    renameThread: (id: string, title: string) =>
      update('UPDATE threads SET title = ? WHERE id = ?', required(title), id),

    setSettled: (id: string, settled: boolean) =>
      update('UPDATE threads SET settledAt = ? WHERE id = ?', settled ? Date.now() : null, id),

    /** Puts a thread right before another in its group, or last. The group's threads trade positions, so other groups' stay put. */
    moveThread(id: string, beforeId: string | null): void {
      if (id === beforeId) return
      const all = threads()
      const groupId = all.find((thread) => thread.id === id)?.groupId
      const order = all.filter((thread) => thread.groupId === groupId && thread.id !== id).map((thread) => thread.id)
      const index = beforeId === null ? order.length : order.indexOf(beforeId)
      if (groupId === undefined || index === -1) throw new Error('That item no longer exists.')
      order.splice(index, 0, id)
      const positions = sql
        .prepare('SELECT coalesce(position, rowid) AS position FROM threads WHERE groupId = ? ORDER BY position DESC')
        .all(groupId)
      together(() => order.forEach((id, i) => update('UPDATE threads SET position = ? WHERE id = ?', Number(positions[i]!['position']), id)))
    },

    /** Hands a thread to another CLI, which can't use the last one's session or what it was always allowed. */
    setCli: (id: string, cli: Cli): void =>
      together(() => {
        update('UPDATE threads SET cli = ?, sessionId = NULL, context = NULL, earlierCost = coalesce(cost, 0) WHERE id = ?', cli, id)
        sql.prepare('DELETE FROM permissions WHERE threadId = ?').run(id)
      }),

    setAccess: (id: string, access: Access) => update('UPDATE threads SET access = ? WHERE id = ?', access, id),

    setSession: (id: string, sessionId: string) => update('UPDATE threads SET sessionId = ? WHERE id = ?', sessionId, id),

    /** For when the next message has to start a new session, whose cost starts again too. */
    dropSession(id: string): void {
      sql.prepare('UPDATE threads SET sessionId = NULL, context = NULL, earlierCost = coalesce(cost, 0) WHERE id = ?').run(id)
    },

    /** Leaves alone what isn't known. The cost is only the current session's. */
    setUsage(id: string, cost: number | null, context: number | null): void {
      sql
        .prepare('UPDATE threads SET cost = coalesce(? + earlierCost, cost), context = coalesce(?, context) WHERE id = ?')
        .run(cost, context, id)
    },

    /** What the user always allows in a thread, in its CLI's own format. */
    getPermissions: (threadId: string): string[] =>
      sql
        .prepare('SELECT permission FROM permissions WHERE threadId = ? ORDER BY rowid')
        .all(threadId)
        .map((row) => String(row['permission'])),

    addPermission(threadId: string, permission: string): void {
      sql.prepare('INSERT OR IGNORE INTO permissions (threadId, permission) VALUES (?, ?)').run(threadId, permission)
    },

    getChanges: (threadId: string): Change[] =>
      sql
        .prepare('SELECT id, change FROM changes WHERE threadId = ? ORDER BY id')
        .all(threadId)
        .map((row) => ({ ...JSON.parse(String(row['change'])), id: Number(row['id']) })),

    addChange(threadId: string, change: Omit<Change, 'id'>): void {
      sql.prepare('INSERT INTO changes (threadId, change) VALUES (?, ?)').run(threadId, JSON.stringify(change))
    },

    /** Without what `getStep` has. */
    getSteps: (threadId: string): Step[] =>
      sql.prepare('SELECT id, messageId, kind, subject, state FROM steps WHERE threadId = ? ORDER BY id').all(threadId) as unknown as Step[],

    getStep(id: number): StepDetails {
      const step = sql.prepare('SELECT detail, output FROM steps WHERE id = ?').get(id)
      if (!step) throw new Error('That step no longer exists.')
      return step as unknown as StepDetails
    },

    /** Adds a step after the thread's last message. */
    addStep: (threadId: string, { kind = 'tool', subject = '', state = 'running', detail = null, output = null }: StepReport): Step =>
      sql
        .prepare(
          `INSERT INTO steps (threadId, messageId, kind, subject, state, detail, output)
           VALUES (?1, (SELECT max(id) FROM messages WHERE threadId = ?1), ?2, ?3, ?4, ?5, ?6)
           RETURNING id, messageId, kind, subject, state`,
        )
        .get(threadId, kind, subject, state, detail, output) as unknown as Step,

    /** Leaves alone what the report doesn't say. */
    updateStep: (id: number, { kind, subject, state, detail, output }: StepReport): Step =>
      sql
        .prepare(
          `UPDATE steps SET kind = coalesce(?, kind), subject = coalesce(?, subject), state = coalesce(?, state),
           detail = coalesce(?, detail), output = coalesce(?, output) WHERE id = ?
           RETURNING id, messageId, kind, subject, state`,
        )
        .get(kind ?? null, subject ?? null, state ?? null, detail ?? null, output ?? null, id) as unknown as Step,

    /** For when a turn is over, so nothing in it can still be running. */
    stopSteps(threadId: string): void {
      sql.prepare("UPDATE steps SET state = 'stopped' WHERE threadId = ? AND state = 'running'").run(threadId)
    },

    getMessages(threadId: string): Message[] {
      const messages = sql.prepare('SELECT * FROM messages WHERE threadId = ? ORDER BY id').all(threadId)
      const images = sql.prepare('SELECT id FROM images WHERE messageId = ? ORDER BY id')
      return messages.map((message) => ({
        ...(message as unknown as Message),
        threads: JSON.parse(String(message['threads'])),
        images: images.all(message['id']!).map((image) => Number(image['id'])),
      }))
    },

    /** Saves how long a turn took with its last reply. Does nothing if it ended without one. */
    setWorked(threadId: string, worked: number): void {
      sql
        .prepare("UPDATE messages SET worked = ? WHERE id = (SELECT max(id) FROM messages WHERE threadId = ?) AND role = 'assistant'")
        .run(worked, threadId)
    },

    getImage(id: number): Image {
      const image = sql.prepare('SELECT type, data FROM images WHERE id = ?').get(id)
      if (!image) throw new Error('That image no longer exists.')
      return image as unknown as Image
    },

    /** `cli` is the one a user's message is sent to. */
    addMessage: (threadId: string, role: Message['role'], text: string, images: Image[] = [], cli: Cli | null = null, attached: string[] = []): void =>
      together(() => {
        const { lastInsertRowid } = sql
          .prepare('INSERT INTO messages (threadId, role, text, cli, threads) VALUES (?, ?, ?, ?, ?)')
          .run(threadId, role, text, cli, JSON.stringify(attached))
        const insert = sql.prepare('INSERT INTO images (messageId, type, data) VALUES (?, ?, ?)')
        for (const { type, data } of images) insert.run(lastInsertRowid, type, data)
        update('UPDATE threads SET activeAt = ? WHERE id = ?', Date.now(), threadId)
      }),
  }
}

function required(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('A name is required.')
  return trimmed
}

/** Place names can hold characters, endings and device names that Windows folders can't. */
export function folderName(name: string): string {
  const safe = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .replace(/[. ]+$/, '')
  if (!safe) return 'Untitled'
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(safe) ? `_${safe}` : safe
}

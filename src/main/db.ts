import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Group, State, Thread } from '../shared.ts'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    folder TEXT NOT NULL,
    placeId TEXT UNIQUE
  ) STRICT;
  CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    groupId TEXT NOT NULL REFERENCES groups(id),
    title TEXT NOT NULL,
    cli TEXT NOT NULL,
    sessionId TEXT,
    settledAt INTEGER
  ) STRICT;
`

export type Db = ReturnType<typeof openDb>

/** `defaultRoot` is where groups without a chosen folder get one. */
export function openDb(file: string, defaultRoot: string) {
  const sql = new DatabaseSync(file)
  sql.exec(SCHEMA)

  const groups = () => sql.prepare('SELECT * FROM groups ORDER BY rowid').all() as unknown as Group[]

  /** Two groups called "Obby" must not end up working in the same folder. */
  function defaultFolder(name: string): string {
    const taken = new Set(groups().map((group) => group.folder.toLowerCase()))
    const base = path.join(defaultRoot, folderName(name))
    let folder = base
    for (let n = 2; taken.has(folder.toLowerCase()); n++) folder = `${base} ${n}`
    return folder
  }

  function update(statement: string, value: string | number | null, id: string): void {
    if (sql.prepare(statement).run(value, id).changes === 0) throw new Error('That item no longer exists.')
  }

  return {
    close: () => sql.close(),

    getState: (): State => ({
      groups: groups(),
      threads: sql.prepare('SELECT * FROM threads ORDER BY rowid DESC').all() as unknown as Thread[],
    }),

    createGroup(name: string, folder: string | null): void {
      const title = required(name)
      sql
        .prepare('INSERT INTO groups (id, name, folder) VALUES (?, ?, ?)')
        .run(randomUUID(), title, folder ?? defaultFolder(title))
    },

    renameGroup: (id: string, name: string) => update('UPDATE groups SET name = ? WHERE id = ?', required(name), id),

    createThread(groupId: string): string {
      const id = randomUUID()
      sql
        .prepare("INSERT INTO threads (id, groupId, title, cli) VALUES (?, ?, 'New thread', 'claude')")
        .run(id, groupId)
      return id
    },

    renameThread: (id: string, title: string) =>
      update('UPDATE threads SET title = ? WHERE id = ?', required(title), id),

    setSettled: (id: string, settled: boolean) =>
      update('UPDATE threads SET settledAt = ? WHERE id = ?', settled ? Date.now() : null, id),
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

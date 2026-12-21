export interface NoteFolder {
  name: string
  /** From the vault, such as Games/Obby. */
  path: string
  folders: NoteFolder[]
  /** The paths of the notes right inside it. */
  notes: string[]
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare

/** Nests notes in their folders, sorted by name as in Obsidian. */
export function nestNotes(files: string[]): NoteFolder {
  const root: NoteFolder = { name: '', path: '', folders: [], notes: [] }
  const folders = new Map([['', root]])
  function find(path: string): NoteFolder {
    const known = folders.get(path)
    if (known) return known
    const end = path.lastIndexOf('/')
    const folder: NoteFolder = { name: path.slice(end + 1), path, folders: [], notes: [] }
    folders.set(path, folder)
    find(path.slice(0, Math.max(end, 0))).folders.push(folder)
    return folder
  }
  for (const file of files) find(file.slice(0, Math.max(file.lastIndexOf('/'), 0))).notes.push(file)
  for (const { folders: inside, notes } of folders.values()) {
    inside.sort((a, b) => byName(a.name, b.name))
    notes.sort(byName)
  }
  return root
}

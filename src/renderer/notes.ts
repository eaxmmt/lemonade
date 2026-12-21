export interface Note {
  root: string
  file: string
  text: string
}

const drafts = new Map<string, Note[]>()
const listeners = new Set<() => void>()
const empty: Note[] = []

export function subscribeNotes(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function notesFor(id: string) {
  return drafts.get(id) ?? empty
}

export function removeNotes(id: string, sent: Note[]) {
  const remaining = notesFor(id).filter(note => !sent.includes(note))
  if (remaining.length) drafts.set(id, remaining)
  else drafts.delete(id)
  listeners.forEach(listener => listener())
}

export function attachNote(id: string, note: Note) {
  const others = notesFor(id).filter(n => n.root !== note.root || n.file !== note.file)
  drafts.set(id, [...others, note])
  listeners.forEach(listener => listener())
}

export function withNotes(text: string, notes: Note[]) {
  return [text, ...notes.map(note => {
    let fence = '```'
    for (const [ticks] of note.text.matchAll(/`{3,}/g)) if (ticks.length >= fence.length) fence = ticks + '`'
    return ['Obsidian reference — ' + note.file, fence + 'markdown', note.text, fence].join('\n')
  })].filter(Boolean).join('\n\n')
}

import { useState } from 'react'
import { Icon } from './icons.tsx'
import { nestNotes, type NoteFolder } from './nestNotes.ts'

const OPEN_KEY = 'openNoteFolders'

function loadOpen(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

interface Props {
  files: string[]
  /** Opens every folder, to show what a search found. */
  searching: boolean
  onOpen: (file: string) => void
}

/** A vault's notes in their folders. It remembers which folders are open. */
export function NoteTree({ files, searching, onOpen }: Props) {
  const [open, setOpen] = useState(loadOpen)

  function toggle(path: string): void {
    const next = open.includes(path) ? open.filter((other) => other !== path) : [...open, path]
    localStorage.setItem(OPEN_KEY, JSON.stringify(next))
    setOpen(next)
  }

  const show = ({ folders, notes }: NoteFolder) => (
    <>
      {folders.map((folder) => {
        const expanded = searching || open.includes(folder.path)
        return (
          <div key={folder.path}>
            <button className="file" title={folder.path} aria-expanded={expanded} disabled={searching} onClick={() => toggle(folder.path)}>
              <Icon name="chevron" />
              <span className="truncate">{folder.name}</span>
            </button>
            {expanded && <div className="note-folder">{show(folder)}</div>}
          </div>
        )
      })}
      {notes.map((file) => (
        <button key={file} className="file" title={file} onClick={() => onOpen(file)}>
          <Icon name="file" />
          <span className="truncate">{file.slice(file.lastIndexOf('/') + 1, -3)}</span>
        </button>
      ))}
    </>
  )
  return show(nestNotes(files))
}

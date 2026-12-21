import { useEffect, useState } from 'react'
import { isBigNews, type Change, type Group } from '../shared.ts'
import { Icon } from './icons.tsx'

interface Props {
  threadId: string
  group: Group
  /** Loads what changed by itself, and leaves an error that's shown alone. */
  load: (read: () => Promise<unknown>) => void
}

/** What one thread's agent edited, by file. Give it the thread's ID as its key. */
export function Changes({ threadId, group, load }: Props) {
  const [changes, setChanges] = useState<Change[]>([])

  useEffect(() => {
    let closed = false
    const show = () =>
      load(async () => {
        const loaded = await window.lemonade.getChanges(threadId)
        if (!closed) setChanges(loaded)
      })
    const stop = window.lemonade.onTurn((event) => {
      if (event.threadId === threadId && isBigNews(event)) show()
    })
    show()
    return () => {
      closed = true
      stop()
    }
  }, [threadId, load])

  const files = Map.groupBy(changes, ({ file }) => file)
  return (
    <>
      {[...files].map(([file, edits]) => (
        <File key={file} file={file} edits={edits} folder={group.folder} />
      ))}
      <p className="muted">
        {files.size === 0 && 'No edits in this thread yet. '}Changes made by commands or Luau aren't listed.
      </p>
    </>
  )
}

function File({ file, edits, folder }: { file: string; edits: Change[]; folder: string }) {
  const [open, setOpen] = useState(false)
  const inStudio = edits.some((edit) => edit.inStudio)
  const name = file.split(inStudio ? '.' : /[\\/]/).pop()
  const total = (key: 'added' | 'removed') => edits.reduce((sum, edit) => sum + edit[key], 0)
  const inFolder = file.toLowerCase().startsWith(`${folder.toLowerCase()}\\`)

  return (
    <>
      <button className="file" title={inFolder ? file.slice(folder.length + 1) : file} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="chevron" />
        <span className="truncate">{name}</span>
        {inStudio && <span className="muted">Studio</span>}
        <span className="counts">
          <span className="added">+{total('added')}</span> <span className="removed">−{total('removed')}</span>
        </span>
      </button>
      {open &&
        edits.map((edit) => (
          <pre key={edit.id} className="diff" tabIndex={0}>
            {edit.lines.map((line, index) => (
              <span key={index} className={KINDS[line[0]!]}>
                {line.startsWith('@@') ? line.slice(3) : line}
              </span>
            ))}
          </pre>
        ))}
    </>
  )
}

const KINDS: Record<string, string> = { '+': 'added', '-': 'removed', '@': 'gap' }

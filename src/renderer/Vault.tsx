import { useEffect, useState, useSyncExternalStore } from 'react'
import { Icon } from './icons.tsx'
import { MessageText } from './MessageText.tsx'
import { attachNote, notesFor, subscribeNotes, type Note } from './notes.ts'

interface Props {
  threadId: string | undefined
  run: (change: () => Promise<unknown>) => Promise<boolean>
}

export function Vault({ threadId, run }: Props) {
  const [vault, setVault] = useState<{ root: string; files: string[] } | null>(null)
  const [query, setQuery] = useState('')
  const [note, setNote] = useState<Note | null>(null)
  const [busy, setBusy] = useState(true)
  const [limit, setLimit] = useState(100)
  const attached = useSyncExternalStore(subscribeNotes, () => notesFor(threadId ?? '').includes(note!))

  useEffect(() => {
    let closed = false
    void run(async () => {
      const current = await window.lemonade.listVault(false)
      if (!closed) setVault(current)
    }).finally(() => { if (!closed) setBusy(false) })
    return () => { closed = true }
  }, [run])

  async function load(choose: boolean) {
    setBusy(true)
    await run(async () => {
      const current = await window.lemonade.listVault(choose)
      if (current?.root !== vault?.root) setQuery('')
      setVault(current)
      setLimit(100)
    })
    setBusy(false)
  }

  async function open(root: string, file: string) {
    setBusy(true)
    await run(async () => {
      const text = await window.lemonade.readNote(root, file)
      setNote({ root, file, text })
    })
    setBusy(false)
  }

  if (note) return (
    <section className="vault">
      <div className="vault-tools">
        <button className="text-button" disabled={busy} onClick={() => setNote(null)}>← Notes</button>
        <button className="text-button" disabled={busy} onClick={() => open(note.root, note.file)}>Reload</button>
        <button className="primary" disabled={!threadId || attached || busy}
          onClick={() => threadId && attachNote(threadId, note)}>{attached ? 'Added' : 'Add to chat'}</button>
      </div>
      {!threadId && <p className="muted">Select a thread to add this note.</p>}
      <p className="muted">{note.file}</p>
      <MessageText text={note.text} />
    </section>
  )

  const matches = vault?.files.filter(file => file.toLowerCase().includes(query.trim().toLowerCase())) ?? []
  return (
    <section className="vault">
      <div className="vault-tools">
        <strong className="truncate" title={vault?.root}>{vault?.root.split(/[\\/]/).pop() || 'Obsidian'}</strong>
        {vault && <button className="text-button" disabled={busy} onClick={() => load(false)}>Refresh</button>}
        <button className="text-button" disabled={busy} onClick={() => load(true)}>{vault ? 'Switch' : 'Open vault'}</button>
      </div>
      {busy ? <p className="muted">Loading notes…</p> : !vault ? (
        <p className="muted">Choose your Obsidian vault folder to read Markdown notes here. Only notes you add to a message are sent with it.</p>
      ) : (
        <>
          <div className="search">
            <label><input type="search" placeholder="Find a note by name or folder" aria-label="Search notes"
              value={query} onChange={event => { setQuery(event.target.value); setLimit(100) }} /></label>
          </div>
          {!matches.length && <p className="muted">{query ? 'No matching notes.' : 'No Markdown notes found.'}</p>}
          {matches.slice(0, limit).map(file => (
            <button key={file} className="file" title={file} onClick={() => open(vault.root, file)}>
              <Icon name="file" /><span className="truncate">{file.slice(0, -3)}</span>
            </button>
          ))}
          {matches.length > limit && <button className="text-button" onClick={() => setLimit(limit + 100)}>Show more</button>}
        </>
      )}
    </section>
  )
}

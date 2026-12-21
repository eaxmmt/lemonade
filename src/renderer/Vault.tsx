import { useEffect, useState, useSyncExternalStore } from 'react'
import { Segmented } from './Segmented.tsx'
import { Icon } from './icons.tsx'
import { MessageText } from './MessageText.tsx'
import { attachNote, notesFor, subscribeNotes, type Note } from './notes.ts'

interface Props {
  threadId: string | undefined
  run: (change: () => Promise<unknown>) => Promise<boolean>
}

export function Vault({ threadId, run }: Props) {
  const [vault, setVault] = useState<{ root: string; files: string[]; screenshots: string[] } | null>(null)
  const [tab, setTab] = useState<'notes' | 'screenshots'>('notes')
  const [shot, setShot] = useState<{ file: string; data: Uint8Array } | null>(null)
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

  async function showScreenshot(file?: string) {
    if (!vault) return
    setBusy(true)
    await run(async () => {
      if (file) {
        setShot({ file, data: await window.lemonade.readScreenshot(vault.root, file) })
      } else {
        const saved = await window.lemonade.takeScreenshot(vault.root)
        setVault({ ...vault, screenshots: [saved.file, ...vault.screenshots] })
        setShot(saved)
      }
    })
    setBusy(false)
  }

  if (shot) return <Screenshot {...shot} back={() => setShot(null)} />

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
        <p className="muted">Choose your Obsidian vault folder to read Markdown notes and save screenshots. Only notes you add to a message are sent with it.</p>
      ) : (
        <>
          <div className="vault-tools">
            <Segmented label="Vault contents" value={tab} onChange={setTab}
              options={[['notes', 'Notes'], ['screenshots', 'Screenshots']] as const} />
          </div>
          {tab === 'screenshots' ? (
            <>
              <div className="vault-tools">
                <button className="primary" onClick={() => showScreenshot()}>Take screenshot</button>
              </div>
              <p className="muted">Lemonade hides briefly and saves this whole display to Screenshots in your vault.</p>
              {!vault.screenshots.length && <p className="muted">No screenshots yet.</p>}
              {vault.screenshots.slice(0, limit).map(file => (
                <button key={file} className="file" title={file} onClick={() => showScreenshot(file)}>
                  <Icon name="file" /><span className="truncate">{file.slice('Screenshots/'.length)}</span>
                </button>
              ))}
              {vault.screenshots.length > limit && <button className="text-button" onClick={() => setLimit(limit + 100)}>Show more</button>}
            </>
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
        </>
      )}
    </section>
  )
}

function Screenshot({ file, data, back }: { file: string; data: Uint8Array; back: () => void }) {
  const [url, setUrl] = useState<string>()
  const [full, setFull] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const src = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: 'image/png' }))
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [data])

  return (
    <section className="vault">
      <div className="vault-tools">
        <button className="text-button" onClick={back}>? Screenshots</button>
        <button className="text-button" onClick={() => setFull(!full)}>{full ? 'Fit to panel' : 'Actual size'}</button>
      </div>
      <p className="muted">{file}</p>
      {failed ? <p className="muted">This screenshot can't be displayed.</p> : (
        <div className="vault-preview">
          {url && <img src={url} alt={file} style={{ maxWidth: full ? 'none' : '100%' }} onError={() => setFailed(true)} />}
        </div>
      )}
    </section>
  )
}

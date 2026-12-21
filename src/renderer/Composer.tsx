import { notesFor, removeNotes, subscribeNotes, withNotes } from './notes.ts'
import { useSyncExternalStore, useEffect, useRef, useState, type KeyboardEvent, type SubmitEvent } from 'react'
import type { Access, ModelSettings, Thread } from '../shared.ts'
import { AccessPicker } from './AccessPicker.tsx'
import { Icon } from './icons.tsx'
import { ModelPicker } from './ModelPicker.tsx'
import { loadChoice, PROVIDERS, saveChoice, type Choice } from './models.ts'

interface Props {
  thread: Thread
  folder: string
  working: boolean
  onSend: (text: string, settings: ModelSettings, images: File[]) => Promise<boolean>
  onStop: () => void
  onAccess: (access: Access) => void
}

interface Attachment {
  file: File
  /** Shows the image. It lasts until it's revoked. */
  url: string
}

/** What's typed and attached but not sent in each thread, so switching threads doesn't lose it. */
const unsent = new Map<string, string>()
const unsentImages = new Map<string, Attachment[]>()

export function Composer({ thread, folder, working, onSend, onStop, onAccess }: Props) {
  const threadId = thread.id
  const notes = useSyncExternalStore(subscribeNotes, () => notesFor(threadId))
  const only = thread.sessionId === null ? null : thread.cli
  const [text, setText] = useState(unsent.get(threadId) ?? '')
  const [images, setImages] = useState(unsentImages.get(threadId) ?? [])
  const filePicker = useRef<HTMLInputElement>(null)
  const [sending, setSending] = useState(false)
  const [picked, setChoice] = useState(() => loadChoice(only))
  // The thread may have been tied to its provider after another was picked.
  const choice = only === null || picked.model.provider === only ? picked : loadChoice(only)
  const [branch, setBranch] = useState<string | null>(null)
  const provider = PROVIDERS[choice.model.provider]

  const ready = !working && !sending && (text.trim() !== '' || images.length > 0 || notes.length > 0)

  // Agents and other apps can switch branches, so look again after each turn and on coming back.
  useEffect(() => {
    let closed = false
    const load = async () => {
      // Not worth an error. It's only shown.
      const found = await window.lemonade.getBranch(folder).catch(() => null)
      if (!closed) setBranch(found)
    }
    void load()
    window.addEventListener('focus', load)
    return () => {
      closed = true
      window.removeEventListener('focus', load)
    }
  }, [folder, working])

  function change(value: string): void {
    unsent.set(threadId, value)
    setText(value)
  }

  function changeImages(next: Attachment[]): void {
    unsentImages.set(threadId, next)
    setImages(next)
  }

  /** Returns whether there were any images to attach. */
  function attach(files: FileList): boolean {
    const added = [...files].filter((file) => file.type.startsWith('image/'))
    if (added.length > 0) changeImages([...images, ...added.map((file) => ({ file, url: URL.createObjectURL(file) }))])
    return added.length > 0
  }

  function detach(image: Attachment): void {
    URL.revokeObjectURL(image.url)
    changeImages(images.filter((other) => other !== image))
  }

  function choose(next: Choice): void {
    saveChoice(next)
    setChoice(next)
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (!ready) return
    setSending(true)
    const files = images.map((image) => image.file)
    if (await onSend(withNotes(text, notes), { cli: choice.model.provider, model: choice.model.id, effort: choice.effort }, files)) {
      removeNotes(threadId, notes)
      change('')
      for (const image of images) URL.revokeObjectURL(image.url)
      changeImages([])
    }
    setSending(false)
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }

  return (
    <form className="composer" onSubmit={submit}>
      <div className="composer-box">
        {notes.map(note => (
          <button key={JSON.stringify([note.root, note.file])} className="text-button note-chip" type="button"
            disabled={sending} title={'Remove ' + note.file} onClick={() => removeNotes(threadId, [note])}>
            <Icon name="file" /><span className="truncate">{note.file}</span><Icon name="close" />
          </button>
        ))}
        {images.length > 0 && (
          <div className="attachments">
            {images.map((image) => (
              <div key={image.url} title={image.file.name}>
                <img src={image.url} alt={image.file.name} />
                <button
                  type="button"
                  title="Remove"
                  aria-label={`Remove ${image.file.name}`}
                  disabled={sending}
                  onClick={() => detach(image)}
                >
                  <Icon name="close" />
                </button>
              </div>
            ))}
          </div>
        )}
        <textarea
          autoFocus
          rows={1}
          aria-label="Message"
          placeholder={`Message ${provider}`}
          value={text}
          readOnly={sending}
          onChange={(event) => change(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={(event) => !sending && attach(event.clipboardData.files) && event.preventDefault()}
        />
        <div className="composer-tools">
          <input
            ref={filePicker}
            hidden
            type="file"
            accept="image/*"
            multiple
            onChange={({ target }) => {
              if (target.files) attach(target.files)
              // Lets the same file be picked again after it's removed.
              target.value = ''
            }}
          />
          <button
            type="button"
            className="icon-button"
            title="Attach images"
            aria-label="Attach images"
            disabled={sending}
            onClick={() => filePicker.current?.click()}
          >
            <Icon name="attach" />
          </button>
          <span className="composer-gap" />
          <ModelPicker choice={choice} only={only} onChange={choose} />
          <button
            type="button"
            className="icon-button"
            title="Voice input isn't available yet"
            aria-label="Voice input"
            disabled
          >
            <Icon name="mic" />
          </button>
          {working ? (
            <button key="stop" type="button" className="primary send" title="Stop" aria-label="Stop" onClick={onStop}>
              <Icon name="stop" />
            </button>
          ) : (
            <button key="send" className="primary send" title="Send" aria-label="Send" disabled={!ready}>
              <Icon name="send" />
            </button>
          )}
        </div>
      </div>
      <div className="composer-info">
        <span title={folder}>
          <Icon name="folder" />
          Current checkout
        </span>
        {branch && (
          <span title={branch}>
            <Icon name="branch" />
            <span className="truncate">{branch}</span>
          </span>
        )}
        <AccessPicker access={thread.access} provider={provider} working={working || sending} onChange={onAccess} />
      </div>
    </form>
  )
}

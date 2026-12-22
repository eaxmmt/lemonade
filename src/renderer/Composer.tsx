import { notesFor, removeNotes, subscribeNotes, withNotes } from './notes.ts'
import { useSyncExternalStore, useRef, useState, type KeyboardEvent, type SubmitEvent } from 'react'
import type { Access, ModelSettings, Thread } from '../shared.ts'
import { AccessPicker } from './AccessPicker.tsx'
import { Icon, ProviderIcon } from './icons.tsx'
import { ModelPicker } from './ModelPicker.tsx'
import { getModels, loadChoice, PROVIDERS, saveChoice, subscribeModels, updateChoice, type Choice } from './models.ts'
import { changeUnsent, subscribeUnsent, unsentIn, type Attachment } from './unsent.ts'
import { useBranch } from './useBranch.ts'

interface Props {
  thread: Thread
  /** All of them, for the names of attached ones. */
  threads: Thread[]
  folder: string
  working: boolean
  onSend: (text: string, settings: ModelSettings, images: File[], attached: string[]) => Promise<boolean>
  onStop: () => void
  onAccess: (access: Access) => void
}

export function Composer({ thread, threads, folder, working, onSend, onStop, onAccess }: Props) {
  const threadId = thread.id
  const notes = useSyncExternalStore(subscribeNotes, () => notesFor(threadId))
  const { text, images, threads: attached, sending } = useSyncExternalStore(subscribeUnsent, () => unsentIn(threadId))
  const filePicker = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState(() => loadChoice(thread.sessionId === null ? null : thread.cli))
  // Shows this again once a provider says what it offers.
  useSyncExternalStore(subscribeModels, getModels)
  const choice = updateChoice(picked)
  const branch = useBranch(folder, working)
  const provider = PROVIDERS[choice.model.provider]
  const takesOver = thread.sessionId !== null && choice.model.provider !== thread.cli

  const ready = !working && !sending && (text.trim() !== '' || images.length > 0 || notes.length > 0)

  /** Returns whether there were any images to attach. */
  function attach(files: FileList): boolean {
    const added = [...files].filter((file) => file.type.startsWith('image/'))
    if (added.length > 0) changeUnsent(threadId, { images: [...images, ...added.map((file) => ({ file, url: URL.createObjectURL(file) }))] })
    return added.length > 0
  }

  function detach(image: Attachment): void {
    URL.revokeObjectURL(image.url)
    changeUnsent(threadId, { images: images.filter((other) => other !== image) })
  }

  function choose(next: Choice): void {
    saveChoice(next)
    setPicked(next)
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (!ready) return
    changeUnsent(threadId, { sending: true })
    const files = images.map((image) => image.file)
    if (await onSend(withNotes(text, notes), { cli: choice.model.provider, model: choice.model.id, effort: choice.effort }, files, attached)) {
      removeNotes(threadId, notes)
      changeUnsent(threadId, { text: '', images: [], threads: [] })
      for (const image of images) URL.revokeObjectURL(image.url)
    }
    changeUnsent(threadId, { sending: false })
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }

  return (
    <form className="composer" onSubmit={submit}>
      <div className="composer-box">
        {threads.filter(({ id }) => attached.includes(id)).map(({ id, cli, title }) => (
          <button key={id} className="text-button note-chip" type="button" disabled={sending}
            title={`Remove ${title}. What was said in it goes along with your message.`} aria-label={`Remove ${title}`}
            onClick={() => changeUnsent(threadId, { threads: attached.filter((other) => other !== id) })}>
            <ProviderIcon provider={cli} /><span className="truncate">{title}</span><Icon name="close" />
          </button>
        ))}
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
          placeholder={takesOver ? `Message ${provider}, which takes over from ${PROVIDERS[thread.cli]} with this conversation` : `Message ${provider}`}
          value={text}
          readOnly={sending}
          onChange={(event) => changeUnsent(threadId, { text: event.target.value })}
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
          <ModelPicker choice={choice} onChange={choose} />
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

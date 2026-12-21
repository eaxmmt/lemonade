import { useState, type KeyboardEvent, type SubmitEvent } from 'react'
import { Icon } from './icons.tsx'

interface Props {
  threadId: string
  working: boolean
  onSend: (text: string) => Promise<boolean>
}

/** What's typed but not sent in each thread, so switching threads doesn't lose it. */
const unsent = new Map<string, string>()

export function Composer({ threadId, working, onSend }: Props) {
  const [text, setText] = useState(unsent.get(threadId) ?? '')
  const [sending, setSending] = useState(false)
  const ready = !working && !sending && text.trim() !== ''

  function change(value: string): void {
    unsent.set(threadId, value)
    setText(value)
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (!ready) return
    setSending(true)
    if (await onSend(text)) change('')
    setSending(false)
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }

  return (
    <form className="composer" onSubmit={submit}>
      <textarea
        autoFocus
        rows={1}
        aria-label="Message"
        placeholder="Message Claude"
        value={text}
        readOnly={sending}
        onChange={(event) => change(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <button className="primary send" title="Send" aria-label="Send" disabled={!ready}>
        <Icon name="send" />
      </button>
    </form>
  )
}

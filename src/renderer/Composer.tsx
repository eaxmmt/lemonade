import { useState, type KeyboardEvent, type SubmitEvent } from 'react'
import { Icon } from './icons.tsx'
import { ModelPicker } from './ModelPicker.tsx'
import { loadChoice, PROVIDERS, saveChoice, type Choice } from './models.ts'

interface Props {
  threadId: string
  folder: string
  working: boolean
  onSend: (text: string) => Promise<boolean>
}

/** What's typed but not sent in each thread, so switching threads doesn't lose it. */
const unsent = new Map<string, string>()

export function Composer({ threadId, folder, working, onSend }: Props) {
  const [text, setText] = useState(unsent.get(threadId) ?? '')
  const [sending, setSending] = useState(false)
  // TODO: runTurn doesn't take a model or effort yet, so this only changes what's shown.
  const [choice, setChoice] = useState(loadChoice)
  const provider = PROVIDERS[choice.model.provider]

  // Sending anyway would quietly use Claude.
  const blocked = choice.model.provider === 'codex' ? "Codex isn't connected yet. Pick a Claude model to send." : null
  const ready = !working && !sending && !blocked && text.trim() !== ''

  function change(value: string): void {
    unsent.set(threadId, value)
    setText(value)
  }

  function choose(next: Choice): void {
    saveChoice(next)
    setChoice(next)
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
      <div className="composer-box">
        <textarea
          autoFocus
          rows={1}
          aria-label="Message"
          placeholder={`Message ${provider}`}
          value={text}
          readOnly={sending}
          onChange={(event) => change(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="composer-tools">
          <span className="composer-note" role="status">
            {blocked}
          </span>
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
          <button className="primary send" title="Send" aria-label="Send" disabled={!ready}>
            <Icon name="send" />
          </button>
        </div>
      </div>
      <div className="composer-info">
        <span title={folder}>
          <Icon name="folder" />
          Current checkout
        </span>
        <span title="Anything that needs approval is refused until Lemonade can ask you.">
          <Icon name="shield" />
          Limited access
        </span>
      </div>
    </form>
  )
}

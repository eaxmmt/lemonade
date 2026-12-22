import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { isBigNews, type Conversation as Saved, type Group, type Message, type ModelSettings, type Step, type Thread } from '../shared.ts'
import { ApprovalCard } from './ApprovalCard.tsx'
import { Composer } from './Composer.tsx'
import { Handoff } from './Handoff.tsx'
import { ProviderIcon } from './icons.tsx'
import { duration } from './duration.ts'
import { MissingFolder } from './MissingFolder.tsx'
import type { FileLink } from './fileLinks.ts'
import { readImage } from './images.ts'
import { MessageText, OpenFile } from './MessageText.tsx'
import { SavedImage } from './SavedImage.tsx'
import { Steps, Thinking } from './Steps.tsx'

interface Props {
  thread: Thread
  group: Group
  /** All of them, for the names of attached ones. */
  threads: Thread[]
  /** The thread it was handed off from. */
  continues: Thread | undefined
  /** The thread whose agent started it. */
  parent: Thread | undefined
  onSelect: (threadId: string) => void
  run: (change: () => Promise<unknown>) => Promise<boolean>
  /** Loads what changed by itself, and leaves an error that's shown alone. */
  load: (read: () => Promise<unknown>) => void
  /** The last turn failed, perhaps because Claude is signed out. */
  onFailed: () => Promise<unknown>
}

/** Adds a step, or replaces it if it was already there. */
function withStep(steps: Step[], step: Step): Step[] {
  const at = steps.findLastIndex(({ id }) => id === step.id)
  return at === -1 ? [...steps, step] : steps.with(at, step)
}

/** One thread's messages and composer. Give it the thread's ID as its key. */
export function Conversation({ thread, group, threads, continues, parent, onSelect, run, load, onFailed }: Props) {
  const threadId = thread.id
  const [conversation, setConversation] = useState<Saved>()
  const scroller = useRef<HTMLDivElement>(null)
  /** Follow new text, unless the user has scrolled up to read. */
  const atBottom = useRef(true)

  useEffect(() => {
    let closed = false
    const show = () =>
      load(async () => {
        const loaded = await window.lemonade.getConversation(threadId)
        if (!closed) setConversation(loaded)
      })
    const stop = window.lemonade.onTurn((event) => {
      if (event.threadId !== threadId) return
      const { draft, step } = event
      if (isBigNews(event)) show()
      else if (step) setConversation((current) => current && { ...current, steps: withStep(current.steps, step) })
      else if (draft !== undefined) setConversation((current) => current && { ...current, draft })
    })
    show()
    return () => {
      closed = true
      stop()
    }
  }, [threadId, load])

  const failed = Boolean(conversation?.error)
  useEffect(() => {
    if (failed) load(onFailed)
  }, [failed, load, onFailed])

  useLayoutEffect(() => {
    if (atBottom.current) scroller.current?.scrollTo(0, scroller.current.scrollHeight)
  }, [conversation])

  function send(text: string, settings: ModelSettings, files: File[], attached: string[]): Promise<boolean> {
    atBottom.current = true
    return run(async () =>
      window.lemonade.sendMessage(threadId, text, settings, await Promise.all(files.map(readImage)), attached),
    )
  }

  const openFile = useCallback(
    ({ file, line }: FileLink) => void run(() => window.lemonade.openFile(group.folder, file, line)),
    [run, group.folder],
  )

  // Drafts change many times a second, and steps far less often.
  const steps = useMemo(() => Map.groupBy(conversation?.steps ?? [], ({ messageId }) => messageId), [conversation?.steps])

  if (!conversation) return null
  const { messages, draft, approvals, error } = conversation
  const approval = approvals[0]

  const isNew = messages.length === 0
  /** Follows a message with the steps that came after it. Only the last ones can still grow. */
  const stepsAfter = (id: number) => {
    const after = steps.get(id)
    return after && <Steps steps={after} live={draft === '' && id === messages.at(-1)?.id} />
  }
  /** Goes before a message whose agent had to be told what was said, by this thread or the one it continues. */
  const handoffBefore = ({ cli }: Message, index: number) => {
    if (!cli) return null
    const last = messages.slice(0, index).findLast((message) => message.cli)?.cli
    if (last) return last !== cli && <Handoff from={last} to={cli} onSelect={onSelect} />
    if (parent) return <Handoff from={parent.cli} to={cli} thread={parent} delegated onSelect={onSelect} />
    return continues && <Handoff from={continues.cli} to={cli} thread={continues} onSelect={onSelect} />
  }
  const isBusy = conversation.steps.some(({ state }) => state === 'running')

  return (
    <div className={`chat${isNew ? ' new' : ''}`} data-chat={threadId}>
      {isNew && (
        <h2>
          {continues ? (
            <>
              What's next after <strong>{continues.title}</strong>?
            </>
          ) : (
            <>
              What should we build in <strong>{group.name}</strong>?
            </>
          )}
        </h2>
      )}
      <div
        hidden={isNew}
        className="conversation"
        ref={scroller}
        onScroll={({ currentTarget: el }) => {
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
      >
        <div className="messages">
          <OpenFile value={openFile}>
            {messages.map((message, index) =>
              message.role === 'assistant' ? (
                <Fragment key={message.id}>
                  {message.worked !== null && <p className="worked muted">Worked for {duration(message.worked)}</p>}
                  <div className="message">
                    <MessageText text={message.text} />
                  </div>
                  {stepsAfter(message.id)}
                </Fragment>
              ) : (
                <Fragment key={message.id}>
                  {handoffBefore(message, index)}
                  <div className="message user">
                    {threads.filter(({ id }) => message.threads.includes(id)).map(({ id, cli, title }) => (
                      <button key={id} className="text-button note-chip" title={`Open ${title}`} onClick={() => onSelect(id)}>
                        <ProviderIcon provider={cli} />
                        <span className="truncate">{title}</span>
                      </button>
                    ))}
                    {message.images.length > 0 && (
                      <div className="message-images">
                        {message.images.map((id) => (
                          <SavedImage key={id} id={id} />
                        ))}
                      </div>
                    )}
                    {message.text && <MessageText text={message.text} />}
                  </div>
                  {stepsAfter(message.id)}
                </Fragment>
              ),
            )}
            {draft && (
              <div className="message">
                <MessageText text={draft} streaming />
              </div>
            )}
          </OpenFile>
          {draft === '' && !approval && !isBusy && <Thinking />}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
      {approval && (
        <ApprovalCard
          key={approval.id}
          approval={approval}
          waiting={approvals.length - 1}
          onAnswer={(answer) => run(() => window.lemonade.answerApproval(threadId, approval.id, answer))}
        />
      )}
      <MissingFolder group={group} run={run} />
      <Composer
        thread={thread}
        threads={threads}
        folder={group.folder}
        working={draft !== null}
        onSend={send}
        onStop={() => run(() => window.lemonade.stopTurn(threadId))}
        onAccess={(access) => run(() => window.lemonade.setAccess(threadId, access))}
      />
    </div>
  )
}

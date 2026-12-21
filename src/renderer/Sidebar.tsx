import { useState } from 'react'
import type { Group, State, Thread } from '../shared.ts'
import { EditableName } from './EditableName.tsx'
import { Icon, Lemon } from './icons.tsx'
import { NewGroup } from './NewGroup.tsx'

type Run = (change: () => Promise<unknown>) => Promise<boolean>

interface Props {
  state: State
  selectedId: string | null
  onSelect: (threadId: string) => void
  run: Run
}

export function Sidebar({ state, selectedId, onSelect, run }: Props) {
  const [adding, setAdding] = useState(false)

  return (
    <nav className="sidebar" aria-label="Threads">
      <header className="titlebar">
        <Lemon />
        <span className="brand">Lemonade</span>
        <button className="icon-button" title="New group" aria-label="New group" onClick={() => setAdding(true)}>
          <Icon name="plus" />
        </button>
      </header>
      {adding && <NewGroup run={run} onClose={() => setAdding(false)} />}
      <div className="groups">
        {state.groups.map((group) => (
          <GroupSection
            key={group.id}
            group={group}
            threads={state.threads.filter((thread) => thread.groupId === group.id)}
            selectedId={selectedId}
            onSelect={onSelect}
            run={run}
          />
        ))}
      </div>
    </nav>
  )
}

interface GroupProps extends Omit<Props, 'state'> {
  group: Group
  threads: Thread[]
}

function GroupSection({ group, threads, selectedId, onSelect, run }: GroupProps) {
  const [open, setOpen] = useState(true)
  const [settledOpen, setSettledOpen] = useState(false)
  const settled = threads.filter((thread) => thread.settledAt !== null)

  async function newThread(): Promise<void> {
    let id = ''
    if (await run(async () => (id = await window.lemonade.createThread(group.id)))) {
      setOpen(true)
      onSelect(id)
    }
  }

  const row = (thread: Thread) => (
    <ThreadRow
      key={thread.id}
      thread={thread}
      selected={thread.id === selectedId}
      onSelect={() => onSelect(thread.id)}
      run={run}
    />
  )

  return (
    <section className="group" aria-label={group.name}>
      <EditableName
        className="group-header"
        name={group.name}
        title={group.folder}
        expanded={open}
        onClick={() => setOpen(!open)}
        onRename={(name) => run(() => window.lemonade.renameGroup(group.id, name))}
      >
        <button
          className="icon-button always"
          title="New thread"
          aria-label={`New thread in ${group.name}`}
          onClick={newThread}
        >
          <Icon name="plus" />
        </button>
      </EditableName>
      {open && (
        <>
          {threads.filter((thread) => thread.settledAt === null).map(row)}
          {settled.length > 0 && (
            <button className="settled-toggle" aria-expanded={settledOpen} onClick={() => setSettledOpen(!settledOpen)}>
              <Icon name="chevron" />
              Settled <span>{settled.length}</span>
            </button>
          )}
          {settledOpen && settled.map(row)}
        </>
      )}
    </section>
  )
}

interface RowProps {
  thread: Thread
  selected: boolean
  onSelect: () => void
  run: Run
}

function ThreadRow({ thread, selected, onSelect, run }: RowProps) {
  const settled = thread.settledAt !== null
  const label = settled ? 'Unsettle' : 'Settle'
  return (
    <EditableName
      className={`thread${selected ? ' selected' : ''}${settled ? ' settled' : ''}`}
      name={thread.title}
      title={thread.title}
      current={selected}
      onClick={onSelect}
      onRename={(title) => run(() => window.lemonade.renameThread(thread.id, title))}
    >
      <button
        className="icon-button"
        title={label}
        aria-label={`${label} ${thread.title}`}
        onClick={() => run(() => window.lemonade.setSettled(thread.id, !settled))}
      >
        <Icon name={settled ? 'undo' : 'check'} />
      </button>
    </EditableName>
  )
}

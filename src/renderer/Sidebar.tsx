import { useEffect, useState, type PointerEvent, type ReactNode } from 'react'
import { isFor, isListed, type Group, type State, type Thread } from '../shared.ts'
import type { Page } from './App.tsx'
import { Connections, CONNECTIONS_ID } from './Connections.tsx'
import { EditableName } from './EditableName.tsx'
import { GroupBadge, Icon, Lemon, ProviderIcon, StudioBadge } from './icons.tsx'
import { PROVIDERS } from './models.ts'
import { NewGroup } from './NewGroup.tsx'
import { startThreadDrag } from './threadDrag.ts'
import { attachThread } from './unsent.ts'
import { ResizeHandle } from './ResizeHandle.tsx'
import { AppUpdateButton } from './AppUpdateButton.tsx'
import { UpdateButton } from './UpdateButton.tsx'

type Run = (change: () => Promise<unknown>) => Promise<boolean>

interface Props {
  state: State
  selectedId: string | null
  page: Page | null
  onSelect: (threadId: string) => void
  /** Opens or closes a page. */
  onPage: (page: Page) => void
  onNewThread: (getGroupId: () => string | Promise<string>) => Promise<boolean>
  /** Continues a thread in a new one, and shows that. */
  onHandOff: (threadId: string) => Promise<boolean>
  onHide: () => void
  /** Show the threads that were shown before and after this one. Null if there's none. */
  onBack: (() => void) | null
  onForward: (() => void) | null
  run: Run
}

/** Threads that need an answer, each group's active threads, then every group's working and settled ones. */
export function Sidebar({ state, selectedId, page, onSelect, onPage, onNewThread, onHandOff, onHide, onBack, onForward, run }: Props) {
  const [adding, setAdding] = useState(false)
  const [search, setSearch] = useState('')
  const [settledShown, setSettledShown] = useState(10)
  const [dragged, setDragged] = useState<Thread | null>(null)
  useMinuteTicks()

  const query = search.trim().toLowerCase()
  const matches = (name: string) => name.toLowerCase().includes(query)
  const groups = new Map(state.groups.map((group) => [group.id, group]))
  const found = state.threads.filter(
    (thread) => matches(thread.title) || matches(groups.get(thread.groupId)?.name ?? ''),
  )
  const isWorking = (thread: Thread) => state.working[thread.id] !== undefined
  const needsYou = found.filter((thread) => state.needsYou.includes(thread.id))
  const working = found.filter((thread) => isWorking(thread) && !needsYou.includes(thread))
  const settled = found
    .filter((thread) => thread.settledAt !== null)
    .sort((a, b) => (b.settledAt ?? 0) - (a.settledAt ?? 0))
  const active = found.filter((thread) => !isWorking(thread) && thread.settledAt === null)
  const shownGroups = state.groups.filter(
    (group) =>
      // A settled thread can be dragged back to its group.
      group.id === dragged?.groupId ||
      (query ? matches(group.name) : isListed(group, state.threads)) ||
      active.some((thread) => thread.groupId === group.id),
  )
  /** Where a new thread goes without picking a group: next to the shown thread, or else the newest one. */
  const nextGroupId = (state.threads.find((thread) => thread.id === selectedId) ?? state.threads[0])?.groupId ?? state.groups[0]?.id
  const nothingFound = query !== '' && found.length === 0 && shownGroups.length === 0

  async function newThread(getGroupId: () => string | Promise<string>): Promise<boolean> {
    const created = await onNewThread(getGroupId)
    // The search would probably hide it.
    if (created) setSearch('')
    return created
  }

  function beginDrag(event: PointerEvent<HTMLButtonElement>, thread: Thread) {
    startThreadDrag(event, thread, () => setDragged(thread), (destination) => {
      setDragged(null)
      if (!destination) return
      if ('attachTo' in destination) return attachThread(destination.attachTo, thread.id)
      void run(async () => {
        if (destination.settle) return window.lemonade.setSettled(thread.id, true)
        if (thread.settledAt !== null) await window.lemonade.setSettled(thread.id, false)
        await window.lemonade.moveThread(thread.id, destination.beforeId)
      })
    })
  }

  const row = (thread: Thread) => (
    <ThreadRow
      key={thread.id}
      thread={thread}
      group={groups.get(thread.groupId)}
      workingSince={state.working[thread.id]}
      usingStudio={state.usingStudio.includes(thread.id)}
      needsYou={state.needsYou.includes(thread.id)}
      selected={thread.id === selectedId}
      onSelect={() => onSelect(thread.id)}
      onPointerDown={(event) => beginDrag(event, thread)}
      onHandOff={async () => {
        // The search would probably hide the new one.
        if (await onHandOff(thread.id)) setSearch('')
      }}
      run={run}
    />
  )

  return (
    <nav className="sidebar" aria-label="Threads">
      <ResizeHandle side="sidebar" />
      <header className="titlebar">
        <button className="icon-button" title="Hide sidebar (Ctrl+B)" aria-label="Hide sidebar" onClick={onHide}>
          <Icon name="sidebar" />
        </button>
        <Lemon />
        <span className="brand">Lemonade</span>
        <button className="icon-button" title="Back (Ctrl+[)" aria-label="Back" disabled={!onBack} onClick={() => onBack?.()}>
          <Icon name="back" />
        </button>
        <button className="icon-button" title="Forward (Ctrl+])" aria-label="Forward" disabled={!onForward} onClick={() => onForward?.()}>
          <Icon name="forward" />
        </button>
      </header>
      <div className="search">
        <label>
          <Icon name="search" />
          <input
            aria-label="Search threads"
            placeholder="Search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && setSearch('')}
          />
        </label>
        <button className="icon-button" title="New group" aria-label="New group" onClick={() => setAdding(true)}>
          <Icon name="newGroup" />
        </button>
        <button
          className="icon-button"
          title={nextGroupId ? `New thread in ${groups.get(nextGroupId)?.name}` : 'New thread'}
          aria-label="New thread"
          onClick={() => (nextGroupId ? void newThread(() => nextGroupId) : setAdding(true))}
        >
          <Icon name="compose" />
        </button>
      </div>
      {adding && <NewGroup groups={state.groups} run={run} onNewThread={newThread} onClose={() => setAdding(false)} />}
      <div className="threads">
        {needsYou.length > 0 && (
          <Section name="Needs you" count={needsYou.length}>
            {needsYou.map(row)}
          </Section>
        )}
        {shownGroups.map((group) => (
          <GroupSection
            key={group.id}
            group={group}
            open={state.open.places.some((place) => isFor(group, place))}
            searching={query !== ''}
            onNewThread={() => newThread(() => group.id)}
            run={run}
          >
            {active.filter((thread) => thread.groupId === group.id).map(row)}
          </GroupSection>
        ))}
        {nothingFound && <p className="muted no-matches">No matches</p>}
        <div className="bottom-sections">
          {working.length > 0 && (
            <Section name="Working" count={working.length}>
              {working.map(row)}
            </Section>
          )}
          {(settled.length > 0 || dragged?.settledAt === null) && (
            <Section name="Settled" count={settled.length} startsClosed searching={query !== ''}>
              {settled.slice(0, settledShown).map(row)}
              {settled.length > settledShown && (
                <button className="show-more-threads" onClick={() => setSettledShown(settledShown + 25)}>
                  <Icon name="chevron" />
                  Show {Math.min(25, settled.length - settledShown)} more
                </button>
              )}
            </Section>
          )}
        </div>
      </div>
      <AppUpdateButton state={state} run={run} />
      <footer className="sidebar-footer">
        <button className="icon-button" title="Settings" aria-label="Settings" aria-pressed={page === 'settings'} onClick={() => onPage('settings')}>
          <Icon name="gear" />
        </button>
        <button className="icon-button" title="Skills" aria-label="Skills" aria-pressed={page === 'skills'} onClick={() => onPage('skills')}>
          <Icon name="book" />
        </button>
        <button className="icon-button" title="Usage" aria-label="Usage" onClick={() => run(window.lemonade.openUsage)}>
          <Icon name="chart" />
        </button>
        <button className="icon-button connections-button" title="Connections" aria-label="Connections" popoverTarget={CONNECTIONS_ID}>
          <Icon name="link" />
        </button>
        <Connections state={state} onSelect={onSelect} onNewThread={newThread} />
        <UpdateButton state={state} run={run} />
      </footer>
    </nav>
  )
}

interface GroupProps {
  group: Group
  /** Whether its place is open in Studio. */
  open: boolean
  /** Shows what was found even if the group is closed. */
  searching: boolean
  onNewThread: () => Promise<boolean>
  run: Run
  children: ReactNode
}

function GroupSection({ group, open, searching, onNewThread, run, children }: GroupProps) {
  const [shown, setShown] = useState(true)
  const expanded = shown || searching

  return (
    <section className="group" data-group={group.id} aria-label={group.name}>
      <EditableName
        className="group-header"
        name={group.name}
        title={group.folder}
        expanded={expanded}
        onClick={() => setShown(!shown)}
        onRename={(name) => run(() => window.lemonade.renameGroup(group.id, name))}
        label={
          <>
            <Icon name="chevron" />
            <Icon name="folder" />
            <span className="truncate">{group.name}</span>
            {open && <StudioBadge />}
          </>
        }
      >
        <button
          className={`icon-button${group.pinned ? ' always' : ''}`}
          title={group.pinned ? 'Unpin' : 'Pin, to keep it here without active threads'}
          aria-label={`Pin ${group.name}`}
          aria-pressed={group.pinned}
          onClick={() => run(() => window.lemonade.setPinned(group.id, !group.pinned))}
        >
          <Icon name="pin" />
        </button>
        <button
          className="icon-button always"
          title="New thread"
          aria-label={`New thread in ${group.name}`}
          onClick={async () => {
            if (await onNewThread()) setShown(true)
          }}
        >
          <Icon name="plus" />
        </button>
      </EditableName>
      {expanded && children}
    </section>
  )
}

interface SectionProps {
  name: 'Needs you' | 'Working' | 'Settled'
  count: number
  startsClosed?: boolean
  /** Shows what was found even if the section is closed. */
  searching?: boolean
  children: ReactNode
}

function Section({ name, count, startsClosed = false, searching = false, children }: SectionProps) {
  const [open, setOpen] = useState(!startsClosed)
  const expanded = open || searching
  return (
    <section aria-label={name} data-settled={name === 'Settled' || undefined} data-needs-you={name === 'Needs you' || undefined}>
      <button className="section-toggle" aria-expanded={expanded} onClick={() => setOpen(!open)}>
        {name} <span>{count}</span>
        <Icon name="chevron" />
      </button>
      {expanded && children}
    </section>
  )
}

interface RowProps {
  thread: Thread
  group: Group | undefined
  workingSince: number | undefined
  usingStudio: boolean
  /** Whether it's waiting for an approval. */
  needsYou: boolean
  selected: boolean
  onSelect: () => void
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
  onHandOff: () => void
  run: Run
}

/** One line for a settled thread, and a card for the others. */
function ThreadRow({ thread, group, workingSince, usingStudio, needsYou, selected, onSelect, onPointerDown, onHandOff, run }: RowProps) {
  const settled = thread.settledAt !== null
  const title = <span className="thread-title truncate">{thread.title}</span>
  const folder = group?.folder.split(/[\\/]/).filter(Boolean).at(-1)
  const badge = <GroupBadge name={group?.name ?? ''} />
  const time = <span className="time">{age(thread.settledAt ?? thread.activeAt)}</span>

  return (
    <div
      className={`row ${settled ? 'settled' : 'card'}${selected ? ' selected' : ''}`}
      data-thread={thread.id}
    >
      <button
        className="row-name"
        title={group ? `${thread.title}\n${group.name}` : thread.title}
        aria-current={selected}
        onPointerDown={workingSince === undefined ? onPointerDown : undefined}
        onClick={onSelect}
      >
        {settled ? (
          <>
            {badge}
            {title}
            {time}
          </>
        ) : (
          <>
            <span className="card-heading">
              {badge}
              <span className="truncate">{group?.name}</span>
              {needsYou ? (
                <span className="time needs-you">Approval</span>
              ) : workingSince !== undefined ? (
                <span className="time working">
                  <Icon name="working" />
                  Working {age(workingSince)}
                </span>
              ) : (
                time
              )}
            </span>
            {title}
            <span className="card-group" title={group?.folder}>
              {usingStudio ? (
                <span className="using-studio" role="img" aria-label="Using Roblox Studio" title="Using Roblox Studio">
                  <Icon name="folder" />
                </span>
              ) : (
                <Icon name="folder" />
              )}
              <span className="truncate">{folder ?? group?.name}</span>
              {thread.editCount > 0 && (
                <span className="edit-count" title="Recorded edits in Changes">
                  {thread.editCount} {thread.editCount === 1 ? 'edit' : 'edits'}
                </span>
              )}
              <span className="card-provider" role="img" aria-label={PROVIDERS[thread.cli]} title={PROVIDERS[thread.cli]}>
                <ProviderIcon provider={thread.cli} />
              </span>
            </span>
          </>
        )}
      </button>
      {/* A working thread has to be stopped first. */}
      {workingSince === undefined && (
        <span className="row-action">
          {thread.sessionId !== null && (
            <button className="icon-button" title="Hand off to a new thread, which knows what was said in this one" aria-label={`Hand off ${thread.title}`} onClick={onHandOff}>
              <Icon name="handOff" />
            </button>
          )}
          {settled ? (
            <button
              className="icon-button"
              title="Unsettle"
              aria-label={`Unsettle ${thread.title}`}
              onClick={() => run(() => window.lemonade.setSettled(thread.id, false))}
            >
              <Icon name="undo" />
            </button>
          ) : (
            <button
              className="text-button"
              aria-label={`Settle ${thread.title}`}
              onClick={() => run(() => window.lemonade.setSettled(thread.id, true))}
            >
              <Icon name="check" />
              Settle
            </button>
          )}
        </span>
      )}
    </div>
  )
}

/** How long ago something was, as "now", "2m", "3h" or "4d". */
function age(since: number | null): string {
  if (since === null) return ''
  const minutes = Math.floor((Date.now() - since) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`
  return `${Math.floor(minutes / (24 * 60))}d`
}

/** Renders again as time passes, so ages stay right. */
function useMinuteTicks(): void {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 15_000)
    return () => clearInterval(timer)
  }, [])
}

import { useEffect, useState, type DragEvent, type HTMLAttributes, type ReactNode } from 'react'
import { isFor, isListed, type Group, type State, type Thread } from '../shared.ts'
import { EditableName } from './EditableName.tsx'
import { Icon, Lemon } from './icons.tsx'
import { useBranch } from './useBranch.ts'
import { PROVIDERS } from './models.ts'
import { NewGroup } from './NewGroup.tsx'
import { ResizeHandle } from './ResizeHandle.tsx'

type Run = (change: () => Promise<unknown>) => Promise<boolean>

interface Props {
  state: State
  selectedId: string | null
  inSettings: boolean
  onSelect: (threadId: string) => void
  /** Opens or closes the settings. */
  onSettings: () => void
  onNewThread: (getGroupId: () => string | Promise<string>) => Promise<boolean>
  run: Run
}

/** Where a dragged thread would go: before the thread with this ID, last in its group, or settled. */
type Drop = string | 'last' | 'settled'

/** Threads that need an answer, each group's active threads, then every group's working and settled ones. */
export function Sidebar({ state, selectedId, inSettings, onSelect, onSettings, onNewThread, run }: Props) {
  const [adding, setAdding] = useState(false)
  const [search, setSearch] = useState('')
  const [settledShown, setSettledShown] = useState(10)
  const [dragged, setDragged] = useState<Thread | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)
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
  const nothingFound = query !== '' && found.length === 0 && shownGroups.length === 0

  async function newThread(getGroupId: () => string | Promise<string>): Promise<boolean> {
    const created = await onNewThread(getGroupId)
    // The search would probably hide it.
    if (created) setSearch('')
    return created
  }

  function endDrag(): void {
    setDragged(null)
    setDrop(null)
  }

  /** Puts a thread before another in its group, or last. */
  function moveDragged(thread: Thread, beforeId: string | null): void {
    endDrag()
    void run(async () => {
      if (thread.settledAt !== null) await window.lemonade.setSettled(thread.id, false)
      await window.lemonade.moveThread(thread.id, beforeId)
    })
  }

  /** Threads stay in their group, because their sessions only carry on in its folder. */
  const dropInGroup = (group: Group): DropTarget =>
    dragged?.groupId !== group.id
      ? {}
      : {
          onDragOver: (event) => {
            event.preventDefault()
            setDrop(threadBelow(event) ?? 'last')
          },
          onDrop: (event) => {
            event.preventDefault()
            // The sidebar would take it too.
            event.stopPropagation()
            moveDragged(dragged, threadBelow(event))
          },
        }

  const dropInSettled: DropTarget =
    dragged?.settledAt !== null
      ? {
          // A settled thread stays settled here.
          onDragOver: (event) => {
            event.stopPropagation()
            setDrop(null)
          },
        }
      : {
          onDragOver: (event) => {
            event.preventDefault()
            setDrop('settled')
          },
          onDrop: (event) => {
            event.preventDefault()
            endDrag()
            void run(() => window.lemonade.setSettled(dragged.id, true))
          },
        }

  /** A settled thread goes back to its group from anywhere outside Settled, as the group may be out of sight. */
  const dropInSidebar: DropTarget = {
    onDragOver: (event) => {
      if (event.defaultPrevented) return
      if (!dragged || dragged.settledAt === null) return setDrop(null)
      event.preventDefault()
      setDrop('last')
    },
    onDrop: (event) => {
      if (!dragged || dragged.settledAt === null) return
      event.preventDefault()
      moveDragged(dragged, null)
    },
  }

  const row = (thread: Thread, showGroup: boolean, branch: string | null = null) => (
    <ThreadRow
      key={thread.id}
      thread={thread}
      branch={branch}
      dragging={dragged?.id === thread.id}
      group={showGroup ? groups.get(thread.groupId) : undefined}
      workingSince={state.working[thread.id]}
      usedStudio={state.usingStudio.includes(thread.id)}
      needsYou={state.needsYou.includes(thread.id)}
      selected={thread.id === selectedId}
      onSelect={() => onSelect(thread.id)}
      dropBefore={drop === thread.id}
      // Chromium cancels a drag if the page changes while it starts.
      onDragStart={() => setTimeout(() => setDragged(thread))}
      onDragEnd={() => setTimeout(endDrag)}
      run={run}
    />
  )

  return (
    <nav
      className="sidebar"
      aria-label="Threads"
      {...dropInSidebar}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDrop(null)}
    >
      <ResizeHandle side="sidebar" />
      <header className="titlebar">
        <Lemon />
        <span className="brand">Lemonade</span>
        <button className="icon-button" title="Settings" aria-label="Settings" aria-pressed={inSettings} onClick={onSettings}>
          <Icon name="gear" />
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
      </div>
      {adding && <NewGroup run={run} onNewThread={newThread} onClose={() => setAdding(false)} />}
      <div className="threads">
        {needsYou.length > 0 && (
          <Section name="Needs you" count={needsYou.length}>
            {needsYou.map((thread) => row(thread, true))}
          </Section>
        )}
        {shownGroups.map((group) => (
          <GroupSection
            key={group.id}
            group={group}
            open={state.open.places.some((place) => isFor(group, place))}
            working={found.some((thread) => thread.groupId === group.id && isWorking(thread))}
            searching={query !== ''}
            onNewThread={() => newThread(() => group.id)}
            dropLast={drop === 'last' && dragged?.groupId === group.id}
            dropTarget={dropInGroup(group)}
            run={run}
          >
            {(branch) => active.filter((thread) => thread.groupId === group.id).map((thread) => row(thread, false, branch))}
          </GroupSection>
        ))}
        {nothingFound && <p className="muted no-matches">No matches</p>}
        <div className="bottom-sections">
          {working.length > 0 && (
            <Section name="Working" count={working.length}>
              {working.map((thread) => row(thread, true))}
            </Section>
          )}
          {(settled.length > 0 || dragged?.settledAt === null) && (
            <Section name="Settled" count={settled.length} dropping={drop === 'settled'} dropTarget={dropInSettled}>
              {settled.slice(0, settledShown).map((thread) => row(thread, true))}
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
    </nav>
  )
}

type DropTarget = Pick<HTMLAttributes<HTMLElement>, 'onDragOver' | 'onDrop'>

/** The first thread in a group whose middle is below the pointer. */
function threadBelow({ currentTarget, clientY }: DragEvent<HTMLElement>): string | null {
  const rows = [...currentTarget.querySelectorAll<HTMLElement>('[data-thread]')]
  const below = rows.find((row) => {
    const { top, height } = row.getBoundingClientRect()
    return clientY < top + height / 2
  })
  return below?.dataset['thread'] ?? null
}

interface GroupProps {
  group: Group
  /** Whether its place is open in Studio. */
  open: boolean
  /** Shows what was found even if the group is closed. */
  working: boolean
  searching: boolean
  onNewThread: () => Promise<boolean>
  /** Whether a dragged thread would go last. */
  dropLast: boolean
  dropTarget: DropTarget
  run: Run
  children: (branch: string | null) => ReactNode
}

function GroupSection({ group, open, working, searching, onNewThread, dropLast, dropTarget, run, children }: GroupProps) {
  const [shown, setShown] = useState(true)
  const branch = useBranch(group.folder, working)
  const expanded = shown || searching

  return (
    <section className={`group${dropLast ? ' drop-last' : ''}`} aria-label={group.name} {...dropTarget}>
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
            {open && (
              <span className="studio-badge" role="img" aria-label="Open in Roblox Studio" title="Open in Roblox Studio">
                <RobloxMark />
                <span>Studio open</span>
              </span>
            )}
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
      {expanded && children(branch)}
    </section>
  )
}

interface SectionProps {
  name: 'Needs you' | 'Working' | 'Settled'
  count: number
  /** Whether a dragged thread would go here. */
  dropping?: boolean
  dropTarget?: DropTarget
  children: ReactNode
}

function Section({ name, count, dropping = false, dropTarget, children }: SectionProps) {
  const [open, setOpen] = useState(true)
  return (
    <section className={dropping ? 'dropping' : undefined} aria-label={name} {...dropTarget}>
      <button className="section-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="chevron" />
        <Icon name={name === 'Working' ? 'working' : name === 'Settled' ? 'check' : 'attention'} />
        {name} <span>{count}</span>
      </button>
      {open && children}
    </section>
  )
}

function RobloxMark() {
  return (
    <svg className="roblox-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d="M5 0L24 5L19 24L0 19Z M9.8 8.2L15.8 9.8L14.2 15.8L8.2 14.2Z" />
    </svg>
  )
}

interface RowProps {
  branch: string | null
  dragging: boolean
  thread: Thread
  /** Set outside the group's own section, to say where the thread belongs. */
  group: Group | undefined
  workingSince: number | undefined
  /** Whether it's waiting for an approval. */
  usedStudio: boolean
  needsYou: boolean
  selected: boolean
  onSelect: () => void
  /** Whether a dragged thread would go right above it. */
  dropBefore: boolean
  onDragStart: () => void
  onDragEnd: () => void
  run: Run
}

/** One line for a settled thread, and a card for the others. */
function ThreadRow({ branch, dragging, thread, group, workingSince, usedStudio, needsYou, selected, onSelect, dropBefore, onDragStart, onDragEnd, run }: RowProps) {
  const settled = thread.settledAt !== null
  const draft = !settled && workingSince === undefined && thread.sessionId === null && thread.title === 'New thread'
  const context = group?.name ?? branch ?? PROVIDERS[thread.cli]
  const title = <span className="thread-title truncate">{thread.editCount ? <span className="edit-count" title="Recorded edits in Changes">{thread.editCount} {thread.editCount === 1 ? 'edit' : 'edits'}</span> : null}{thread.title}</span>
  const time = <span className="time">{age(thread.settledAt ?? thread.activeAt)}</span>

  return (
    <div
      className={`row ${settled ? 'settled' : 'card'}${selected ? ' selected' : ''}${dropBefore ? ' drop-before' : ''}`}
      data-thread={thread.id}
      data-dragging={dragging || undefined}
      // Working threads are only in the list of what's working, which has its own order.
      draggable={workingSince === undefined}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move'
        // Chromium snapshots the row before the next paint.
        const row = event.currentTarget
        row.classList.add('drag-preview')
        requestAnimationFrame(() => row.classList.remove('drag-preview'))
        onDragStart()
      }}
      onDragEnd={onDragEnd}
    >
      <button
        className="row-name"
        title={group ? `${thread.title}\n${group.name}` : thread.title}
        aria-current={selected}
        onClick={onSelect}
      >
        {settled ? (
          <>
            {title}
            {time}
          </>
        ) : (
          <>
            <span className="card-provider" role="img" aria-label={PROVIDERS[thread.cli]} title={PROVIDERS[thread.cli]} />
            <span className="card-copy">
              {title}
              <span className={group && usedStudio ? 'card-group studio' : 'card-group'}>
                {group && usedStudio && <RobloxMark />}
                <span className="truncate">{context}</span>
                {group && usedStudio && <span className="studio-used">&middot; Used Studio</span>}
                {(workingSince ?? thread.activeAt) !== null && <span>&middot; {age(workingSince ?? thread.activeAt)}</span>}
              </span>
            </span>
            {needsYou ? <span className="time needs-you">Approval</span> : draft && <span className="draft">Draft</span>}
          </>
        )}
      </button>
      {settled ? (
        <button
          className="row-action icon-button"
          title="Unsettle"
          aria-label={`Unsettle ${thread.title}`}
          onClick={() => run(() => window.lemonade.setSettled(thread.id, false))}
        >
          <Icon name="undo" />
        </button>
      ) : (
        // A working thread has to be stopped first.
        workingSince === undefined && (
          <button
            className="row-action text-button"
            aria-label={`Settle ${thread.title}`}
            onClick={() => run(() => window.lemonade.setSettled(thread.id, true))}
          >
            <Icon name="check" />
            Settle
          </button>
        )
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

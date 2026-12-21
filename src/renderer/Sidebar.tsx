import { useEffect, useState, type ReactNode } from 'react'
import type { Group, Place, State, Thread } from '../shared.ts'
import { EditableName } from './EditableName.tsx'
import { Icon, Lemon, ProviderIcon } from './icons.tsx'
import { PROVIDERS } from './models.ts'
import { NewGroup } from './NewGroup.tsx'

type Run = (change: () => Promise<unknown>) => Promise<boolean>

interface Props {
  state: State
  selectedId: string | null
  inSettings: boolean
  onSelect: (threadId: string) => void
  /** Opens or closes the settings. */
  onSettings: () => void
  run: Run
}

/** Threads that need an answer, open places to add, each group's active threads, then every group's working and settled ones. */
export function Sidebar({ state, selectedId, inSettings, onSelect, onSettings, run }: Props) {
  const [adding, setAdding] = useState(false)
  const [search, setSearch] = useState('')
  const [settledShown, setSettledShown] = useState(10)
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
    (group) => matches(group.name) || active.some((thread) => thread.groupId === group.id),
  )
  const newPlaces = state.open.places.filter(
    (place) => matches(place.name) && !state.groups.some((group) => isFor(group, place)),
  )
  const nothingFound = query !== '' && found.length === 0 && shownGroups.length === 0 && newPlaces.length === 0

  async function newThread(group: Group): Promise<boolean> {
    let id = ''
    const created = await run(async () => (id = await window.lemonade.createThread(group.id)))
    if (created) {
      // The search would probably hide it.
      setSearch('')
      onSelect(id)
    }
    return created
  }

  const row = (thread: Thread, showGroup: boolean) => {
    const index = state.groups.findIndex((group) => group.id === thread.groupId)
    return (
      <ThreadRow
        key={thread.id}
        thread={thread}
        group={showGroup ? state.groups[index] : undefined}
        groupIndex={index}
        workingSince={state.working[thread.id]}
        needsYou={state.needsYou.includes(thread.id)}
        selected={thread.id === selectedId}
        onSelect={() => onSelect(thread.id)}
        run={run}
      />
    )
  }

  return (
    <nav className="sidebar" aria-label="Threads">
      <header className="titlebar">
        <Lemon />
        <span className="brand">Lemonade</span>
        <button className="icon-button" title="Settings" aria-label="Settings" aria-pressed={inSettings} onClick={onSettings}>
          <Icon name="gear" />
        </button>
      </header>
      <div className="search">
        <Icon name="search" />
        <input
          aria-label="Search threads"
          placeholder="Search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => event.key === 'Escape' && setSearch('')}
        />
        <button className="icon-button" title="New group" aria-label="New group" onClick={() => setAdding(true)}>
          <Icon name="newGroup" />
        </button>
      </div>
      {adding && <NewGroup run={run} onClose={() => setAdding(false)} />}
      <div className="threads">
        {needsYou.length > 0 && (
          <Section name="Needs you" count={needsYou.length}>
            {needsYou.map((thread) => row(thread, true))}
          </Section>
        )}
        {newPlaces.length > 0 && (
          <Section name="Open now" count={newPlaces.length}>
            {newPlaces.map((place) => (
              <PlaceRow key={place.placeId ?? `file:${place.name}`} place={place} run={run} />
            ))}
          </Section>
        )}
        {state.open.unseen && (
          <p className="muted studio-hint">
            Studio is running, but Lemonade can't see a place. Open one, or in Studio turn on Assistant → … → Manage MCP
            Servers → Enable Studio as MCP server.
          </p>
        )}
        {shownGroups.map((group) => (
          <GroupSection
            key={group.id}
            group={group}
            index={state.groups.indexOf(group)}
            open={state.open.places.some((place) => isFor(group, place))}
            searching={query !== ''}
            onNewThread={() => newThread(group)}
            run={run}
          >
            {active.filter((thread) => thread.groupId === group.id).map((thread) => row(thread, false))}
          </GroupSection>
        ))}
        {nothingFound && <p className="muted no-matches">No matches</p>}
        <div className="bottom-sections">
          {working.length > 0 && (
            <Section name="Working" count={working.length}>
              {working.map((thread) => row(thread, true))}
            </Section>
          )}
          {settled.length > 0 && (
            <Section name="Settled" count={settled.length}>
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

/** Local files have no ID to go by, only their name. */
function isFor(group: Group, place: Place): boolean {
  if (group.placeId || place.placeId) return group.placeId === place.placeId
  return group.name.toLowerCase() === place.name.toLowerCase()
}

/** An open place that has no group yet. */
function PlaceRow({ place, run }: { place: Place; run: Run }) {
  const [adding, setAdding] = useState(false)

  async function add(): Promise<void> {
    setAdding(true)
    await run(() => window.lemonade.createGroup(place.name, null, place.placeId))
    setAdding(false)
  }

  return (
    <div className="row place">
      <OpenDot />
      <span className="truncate" title={place.name}>
        {place.name}
      </span>
      <button className="text-button" aria-label={`Add ${place.name}`} disabled={adding} onClick={add}>
        <Icon name="plus" />
        Add
      </button>
    </div>
  )
}

function OpenDot() {
  return <span className="open-dot" role="img" aria-label="Open in Studio" title="Open in Studio" />
}

interface GroupProps {
  group: Group
  index: number
  /** Whether its place is open in Studio. */
  open: boolean
  /** Shows what was found even if the group is closed. */
  searching: boolean
  onNewThread: () => Promise<boolean>
  run: Run
  children: ReactNode
}

function GroupSection({ group, index, open, searching, onNewThread, run, children }: GroupProps) {
  const [shown, setShown] = useState(true)
  const expanded = shown || searching

  return (
    <section className="group" aria-label={group.name}>
      <EditableName
        className="group-header"
        name={group.name}
        title={group.folder}
        expanded={expanded}
        onClick={() => setShown(!shown)}
        onRename={(name) => run(() => window.lemonade.renameGroup(group.id, name))}
        label={
          <>
            <Badge name={group.name} index={index} />
            <span className="truncate">{group.name}</span>
            {open && <OpenDot />}
            <Icon name="chevron" />
          </>
        }
      >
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

function Section({ name, count, children }: { name: string; count: number; children: ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <section aria-label={name}>
      <button className="section-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {name} <span>{count}</span>
        <Icon name="chevron" />
      </button>
      {open && children}
    </section>
  )
}

interface RowProps {
  thread: Thread
  /** Set outside the group's own section, to say where the thread belongs. */
  group: Group | undefined
  groupIndex: number
  workingSince: number | undefined
  /** Whether it's waiting for an approval. */
  needsYou: boolean
  selected: boolean
  onSelect: () => void
  run: Run
}

/** One line for a settled thread, and a card for the others. */
function ThreadRow({ thread, group, groupIndex, workingSince, needsYou, selected, onSelect, run }: RowProps) {
  const settled = thread.settledAt !== null
  const badge = group && <Badge name={group.name} index={groupIndex} />
  const title = <span className="thread-title truncate">{thread.title}</span>
  const time = <span className="time">{age(thread.settledAt ?? thread.activeAt)}</span>

  return (
    <EditableName
      className={`${settled ? 'settled' : 'card'}${selected ? ' selected' : ''}`}
      name={thread.title}
      title={group ? `${thread.title}\n${group.name}` : thread.title}
      current={selected}
      onClick={onSelect}
      onRename={(title) => run(() => window.lemonade.renameThread(thread.id, title))}
      label={
        settled ? (
          <>
            {badge}
            {title}
            {time}
          </>
        ) : (
          <>
            <span className="card-line">
              {badge ?? <ProviderIcon provider={thread.cli} />}
              <span className="truncate">{group?.name ?? PROVIDERS[thread.cli]}</span>
              {needsYou ? (
                <span className="time needs-you">Needs you</span>
              ) : workingSince === undefined ? (
                time
              ) : (
                <span className="time working">
                  <Icon name="working" />
                  Working{age(workingSince) !== 'now' && ` ${age(workingSince)}`}
                </span>
              )}
            </span>
            <span className="card-line">
              {title}
              {group && <ProviderIcon provider={thread.cli} />}
            </span>
          </>
        )
      }
    >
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
        // A working thread has to be stopped first.
        workingSince === undefined && (
          <button
            className="text-button"
            aria-label={`Settle ${thread.title}`}
            onClick={() => run(() => window.lemonade.setSettled(thread.id, true))}
          >
            <Icon name="check" />
            Settle
          </button>
        )
      )}
    </EditableName>
  )
}

/** A group's initials, in a color of its own. */
function Badge({ name, index }: { name: string; index: number }) {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? []
  const letters = words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...(words[0] ?? '?')].slice(0, 2)
  // Turning by the golden angle keeps neighbors' colors apart.
  const hue = (315 + index * 137.5) % 360
  return (
    <span
      className="badge"
      aria-hidden="true"
      style={{ background: `hsl(${hue} 60% 22%)`, color: `hsl(${hue} 85% 78%)` }}
    >
      {letters.join('').toUpperCase()}
    </span>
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

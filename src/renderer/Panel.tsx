import { useState } from 'react'
import { isFor, type Group, type OpenPlaces, type Place, type State, type Thread } from '../shared.ts'
import { Changes } from './Changes.tsx'
import { Icon, OpenDot } from './icons.tsx'
import { Tabs } from './Tabs.tsx'
import { Usage } from './Usage.tsx'

type Run = (change: () => Promise<unknown>) => Promise<boolean>

interface Props {
  state: State
  /** The one that's shown, with its group. */
  thread: Thread | undefined
  group: Group | undefined
  run: Run
}

const TAB_KEY = 'panelTab'
type Tab = 'changes' | 'usage' | 'studio'

/** The right side of the window, for what's going on around the threads. */
export function Panel({ state, thread, group, run }: Props) {
  const [tab, setTab] = useState(() => (localStorage.getItem(TAB_KEY) ?? 'changes') as Tab)
  const isAdded = (place: Place) => state.groups.some((group) => isFor(group, place))
  const hasNew = state.open.places.some((place) => !isAdded(place))

  function show(tab: Tab): void {
    localStorage.setItem(TAB_KEY, tab)
    setTab(tab)
  }

  const studio = (
    <>
      Studio
      {hasNew && <span className="open-dot" role="img" aria-label="New place open" title="New place open" />}
    </>
  )
  return (
    <aside className="panel" aria-label="Panel">
      <header className="titlebar">
        <Tabs className="tabs" label="Panel" tabs={{ changes: 'Changes', usage: 'Usage', studio }} current={tab} onChange={show} />
      </header>
      <div className="panel-body">
        {tab === 'usage' && <Usage thread={thread} working={Object.keys(state.working).join()} />}
        {tab === 'studio' && <Studio open={state.open} isAdded={isAdded} run={run} />}
        {tab === 'changes' &&
          (thread && group ? (
            <Changes key={thread.id} threadId={thread.id} group={group} run={run} />
          ) : (
            <p className="muted">Pick a thread to see what it changed.</p>
          ))}
      </div>
    </aside>
  )
}

function Studio({ open: { places, unseen }, isAdded, run }: { open: OpenPlaces; isAdded: (place: Place) => boolean; run: Run }) {
  if (places.length === 0) {
    return (
      <p className="muted">
        {unseen
          ? "Studio is running, but Lemonade can't see a place. Open one, or in Studio turn on Assistant → … → Manage MCP Servers → Enable Studio as MCP server."
          : 'No places open in Studio.'}
      </p>
    )
  }
  return places.map((place) => (
    <PlaceRow key={place.placeId ?? `file:${place.name}`} place={place} added={isAdded(place)} run={run} />
  ))
}

function PlaceRow({ place, added, run }: { place: Place; added: boolean; run: Run }) {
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
      {!added && (
        <button className="text-button" aria-label={`Add ${place.name}`} disabled={adding} onClick={add}>
          <Icon name="plus" />
          Add
        </button>
      )}
    </div>
  )
}

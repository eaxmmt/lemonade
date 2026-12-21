import { useState } from 'react'
import { isFor, type Group, type Place, type State, type Thread } from '../shared.ts'
import { Changes } from './Changes.tsx'
import { Icon, OpenDot } from './icons.tsx'
import { Usage } from './Usage.tsx'

type Run = (change: () => Promise<unknown>) => Promise<boolean>

interface Props {
  state: State
  /** The one that's shown, with its group. */
  thread: Thread | undefined
  group: Group | undefined
  run: Run
}

/** The right side of the window, for what's going on around the threads. */
export function Panel({ state, thread, group, run }: Props) {
  const { places, unseen } = state.open
  return (
    <aside className="panel" aria-label="Panel">
      <header className="titlebar" />
      <section aria-label="Open in Studio">
        <h2>Open in Studio</h2>
        {places.map((place) => (
          <PlaceRow
            key={place.placeId ?? `file:${place.name}`}
            place={place}
            added={state.groups.some((group) => isFor(group, place))}
            run={run}
          />
        ))}
        {places.length === 0 && (
          <p className="muted">
            {unseen
              ? "Studio is running, but Lemonade can't see a place. Open one, or in Studio turn on Assistant → … → Manage MCP Servers → Enable Studio as MCP server."
              : 'No places open.'}
          </p>
        )}
      </section>
      <Usage thread={thread} working={Object.keys(state.working).join()} />
      {thread && group && <Changes key={thread.id} threadId={thread.id} group={group} run={run} />}
    </aside>
  )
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

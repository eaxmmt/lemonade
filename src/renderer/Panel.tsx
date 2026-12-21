import { useState } from 'react'
import { isFor, type Place, type State } from '../shared.ts'
import { Icon, OpenDot } from './icons.tsx'

type Run = (change: () => Promise<unknown>) => Promise<boolean>

/** The right side of the window, for what's going on around the threads. */
export function Panel({ state, run }: { state: State; run: Run }) {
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

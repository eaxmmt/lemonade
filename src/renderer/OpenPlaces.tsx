import { useState } from 'react'
import { isFor, type Group, type OpenPlaces as Open, type Place } from '../shared.ts'
import { Icon, OpenDot } from './icons.tsx'

interface Props {
  open: Open
  groups: Group[]
  run: (change: () => Promise<unknown>) => Promise<boolean>
}

/** A pill for each place that's open in Studio. Clicking one without a group adds it. */
export function OpenPlaces({ open: { places, unseen }, groups, run }: Props) {
  if (places.length === 0) {
    return unseen ? (
      <details className="places">
        <summary>Can't see a place in Studio</summary>
        <p className="muted">Open one, or in Studio turn on Assistant → … → Manage MCP Servers → Enable Studio as MCP server.</p>
      </details>
    ) : null
  }
  return (
    <div className="places" role="group" aria-label="Open in Studio">
      {places.map((place) => {
        const key = place.placeId ?? `file:${place.name}`
        if (!groups.some((group) => isFor(group, place))) return <NewPlace key={key} place={place} run={run} />
        return (
          <span key={key} title={`${place.name} is open in Studio`}>
            <OpenDot />
            <span className="truncate">{place.name}</span>
          </span>
        )
      })}
    </div>
  )
}

function NewPlace({ place, run }: { place: Place; run: Props['run'] }) {
  const [adding, setAdding] = useState(false)

  async function add(): Promise<void> {
    setAdding(true)
    await run(() => window.lemonade.createGroup(place.name, null, place.placeId))
    setAdding(false)
  }

  return (
    <button title={`Add ${place.name} to the sidebar`} aria-label={`Add ${place.name}`} disabled={adding} onClick={add}>
      <OpenDot />
      <span className="truncate">{place.name}</span>
      <Icon name="plus" />
    </button>
  )
}

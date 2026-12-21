import { useState } from 'react'
import { isFor, type Group, type OpenPlaces as Open, type Place } from '../shared.ts'
import { Icon, OpenDot } from './icons.tsx'

interface Props {
  open: Open
  blenderOpen: boolean
  groups: Group[]
  run: (change: () => Promise<unknown>) => Promise<boolean>
}

/** A pill for each place that's open in Studio, and one for Blender. Clicking a place without a group adds it. */
export function OpenPlaces({ open: { places, unseen }, blenderOpen, groups, run }: Props) {
  const count = (place: Place) => places.filter((other) => !other.placeId && !place.placeId && other.name.toLowerCase() === place.name.toLowerCase()).length
  const clash = places.find((place) => count(place) > 1)
  if (places.length === 0 && !unseen && !blenderOpen) return null
  return (
    <div className="places" role="group" aria-label="Open apps">
      {unseen && (
        <details>
          <summary>Can't see a place in Studio</summary>
          <p className="muted">Open one, or in Studio turn on Assistant → … → Manage MCP Servers → Enable Studio as MCP server.</p>
        </details>
      )}
      {clash && (
        <details>
          <summary>More than one {clash.name} is open</summary>
          <p className="muted">Threads can't tell local files with the same name apart. Close the ones you don't mean, or rename a file.</p>
        </details>
      )}
      {places.map((place) => {
        const key = place.placeId ?? place.studioId
        if (!groups.some((group) => isFor(group, place))) return <NewPlace key={key} place={place} run={run} />
        return (
          <span key={key} title={`${place.name} is open in Studio`}>
            <OpenDot />
            <span className="truncate">{place.name}</span>
          </span>
        )
      })}
      {blenderOpen && (
        <span title="Threads can use Blender">
          <OpenDot label="Connected" />
          Blender
        </span>
      )}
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

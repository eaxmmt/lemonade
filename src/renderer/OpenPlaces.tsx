import { useState, type ReactNode } from 'react'
import { isFor, isListed, type Group, type OpenPlaces as Open, type Place, type Thread } from '../shared.ts'
import { Icon, OpenDot } from './icons.tsx'

interface Props {
  open: Open
  blenderOpen: boolean
  groups: Group[]
  threads: Thread[]
  onNewThread: (getGroupId: () => string | Promise<string>) => Promise<boolean>
}

/** A pill for each place that's open in Studio, and one for Blender. Clicking a place that isn't in the sidebar starts a thread in it. */
export function OpenPlaces({ open: { places, unseen }, blenderOpen, groups, threads, onNewThread }: Props) {
  if (places.length === 0 && !unseen && !blenderOpen) return null
  return (
    <div className="places" role="group" aria-label="Open apps">
      <StudioHints places={places} unseen={unseen} />
      {places.map((place) => {
        const key = place.placeId ?? place.studioId
        const group = groups.find((group) => isFor(group, place))
        if (!group || !isListed(group, threads)) {
          return (
            <NewThreadIn key={key} place={place} group={group} onNewThread={onNewThread}>
              <OpenDot />
              <span className="truncate">{place.name}</span>
              <Icon name="plus" />
            </NewThreadIn>
          )
        }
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

/** What to do when threads can't tell what's open in Studio. */
export function StudioHints({ places, unseen }: Open) {
  const count = (place: Place) => places.filter((other) => !other.placeId && !place.placeId && other.name.toLowerCase() === place.name.toLowerCase()).length
  const clash = places.find((place) => count(place) > 1)
  return (
    <>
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
    </>
  )
}

interface NewThreadProps {
  place: Place
  /** Added first if there's none. */
  group: Group | undefined
  onNewThread: Props['onNewThread']
  className?: string
  children: ReactNode
}

/** A button that starts a thread in a place. */
export function NewThreadIn({ place, group, onNewThread, className, children }: NewThreadProps) {
  const [adding, setAdding] = useState(false)

  async function add(): Promise<void> {
    setAdding(true)
    await onNewThread(() => group?.id ?? window.lemonade.createGroup(place.name, null, place.placeId))
    setAdding(false)
  }

  return (
    <button className={className} title={`New thread in ${place.name}`} aria-label={`New thread in ${place.name}`} disabled={adding} onClick={add}>
      {children}
    </button>
  )
}

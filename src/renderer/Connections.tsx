import { useState, type ReactNode } from 'react'
import { isFor, type Group, type OpenPlaces, type Place, type State, type Thread } from '../shared.ts'
import { Icon, OpenDot, ProviderIcon } from './icons.tsx'

interface Props {
  state: State
  onSelect: (threadId: string) => void
  onNewThread: (getGroupId: () => string | Promise<string>) => Promise<boolean>
}

export const CONNECTIONS_ID = 'connections'

/** What's open in Studio and Blender, with the threads that are working in each. It opens over its button in the sidebar. */
export function Connections({ state, onSelect, onNewThread }: Props) {
  const { places, unseen } = state.open
  const blenderThreads = state.threads.filter((thread) => thread.id === state.usingBlender)
  return (
    <div
      id={CONNECTIONS_ID}
      className="connections"
      popover="auto"
      role="dialog"
      aria-label="Connections"
      onClick={({ target, currentTarget }) => (target as Element).closest('button') && currentTarget.hidePopover()}
    >
      <section aria-label="Roblox Studio">
        <h2>Roblox Studio</h2>
        <StudioHints places={places} unseen={unseen} />
        {places.length === 0 && !unseen && <p className="muted">Studio isn't open.</p>}
        {places.map((place) => (
          <article key={place.studioId} className="connection" aria-label={place.name}>
            <header>
              <OpenDot />
              <h3 className="truncate" title={place.placeId ? `Place ${place.placeId}` : 'Local file'}>
                {place.name}
              </h3>
              <NewThreadIn className="icon-button" place={place} group={state.groups.find((group) => isFor(group, place))} onNewThread={onNewThread}>
                <Icon name="plus" />
              </NewThreadIn>
            </header>
            <ActiveThreads
              threads={state.threads.filter((thread) => state.inStudio[thread.id] === place.studioId)}
              state={state}
              using={(thread) => (state.usingStudio.includes(thread.id) ? 'Using Studio' : 'Working')}
              none="No threads are working here."
              onSelect={onSelect}
            />
          </article>
        ))}
      </section>
      <section aria-label="Blender">
        <h2>Blender</h2>
        {state.blenderOpen || blenderThreads.length > 0 ? (
          <article className="connection" aria-label="Blender">
            <header>
              {state.blenderOpen && <OpenDot label="Connected" />}
              <h3>{state.blenderOpen ? 'Connected' : 'Disconnected'}</h3>
            </header>
            <ActiveThreads threads={blenderThreads} state={state} using={() => 'Using Blender'} none="No thread is using it." onSelect={onSelect} />
          </article>
        ) : (
          <p className="muted">Not connected. Open Blender, or set it up in Settings first.</p>
        )}
      </section>
    </div>
  )
}

/** What to do when threads can't tell what's open in Studio. */
function StudioHints({ places, unseen }: OpenPlaces) {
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
function NewThreadIn({ place, group, onNewThread, className, children }: NewThreadProps) {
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

interface ActiveProps {
  threads: Thread[]
  state: State
  /** What a thread is doing. */
  using: (thread: Thread) => string
  /** Said when there are no threads. */
  none: string
  onSelect: (threadId: string) => void
}

function ActiveThreads({ threads, state, using, none, onSelect }: ActiveProps) {
  if (threads.length === 0) return <p className="muted">{none}</p>
  return (
    <ul>
      {threads.map((thread) => (
        <li key={thread.id}>
          <button title={thread.title} onClick={() => onSelect(thread.id)}>
            <ProviderIcon provider={thread.cli} />
            <span className="truncate">{thread.title}</span>
            {state.needsYou.includes(thread.id) ? (
              <span className="time needs-you">Needs you</span>
            ) : (
              <span className="time working">
                <Icon name="working" />
                {using(thread)}
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  )
}

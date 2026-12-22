import { isFor, type State, type Thread } from '../shared.ts'
import { Icon, OpenDot, ProviderIcon } from './icons.tsx'
import { NewThreadIn, StudioHints } from './OpenPlaces.tsx'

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

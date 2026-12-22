import { isFor, type Group, type State, type Thread } from '../shared.ts'
import { Icon, OpenDot, ProviderIcon, StudioMark } from './icons.tsx'
import { useBranch } from './useBranch.ts'
import { showCost } from './usageData.ts'

export const DETAILS_ID = 'thread-details'

interface Props {
  state: State
  thread: Thread
  group: Group
  /** There's no room for it next to the conversation, so it opens over it. */
  popover: boolean
  onSelect: (threadId: string) => void
  onChanges: () => void
  onHandOff: () => void
}

/** A card on the conversation, with where a thread works, what it has used and the threads around it. */
export function ThreadDetails({ state, thread, group, popover, onSelect, onChanges, onHandOff }: Props) {
  const branch = useBranch(group.folder, thread.id in state.working)
  const place = state.open.places.find((place) => isFor(group, place))
  const usingStudio = state.usingStudio.includes(thread.id)
  const find = (id: string | null) => state.threads.find((other) => other.id === id)
  const related = [
    { name: 'Gave it this task', threads: [find(thread.parentId)] },
    { name: 'Handed off from', threads: [find(thread.continuesId)] },
    { name: 'Tasks it gave out', threads: state.threads.filter(({ parentId }) => parentId === thread.id) },
    { name: 'Handed off to', threads: state.threads.filter(({ continuesId }) => continuesId === thread.id) },
  ].map(({ name, threads }) => ({ name, threads: threads.filter((other) => other !== undefined) }))

  return (
    <aside
      id={DETAILS_ID}
      className="details-card"
      aria-label="Thread details"
      popover={popover ? 'auto' : undefined}
      onClick={({ target, currentTarget }) => popover && (target as Element).closest('button') && currentTarget.hidePopover()}
    >
      <section>
        <h2>Workspace</h2>
        <p title={group.folder}>
          <Icon name="folder" />
          <span className="truncate">{group.folder.split(/[\\/]/).filter(Boolean).at(-1)}</span>
        </p>
        {branch && (
          <p title={branch}>
            <Icon name="branch" />
            <span className="truncate">{branch}</span>
          </p>
        )}
        {(place || usingStudio) && (
          <p>
            {usingStudio ? <StudioMark label="Roblox Studio" /> : <OpenDot />}
            {usingStudio ? 'Using Roblox Studio' : 'Open in Roblox Studio'}
          </p>
        )}
        {state.usingBlender === thread.id && (
          <p>
            <OpenDot label="Blender" />
            Using Blender
          </p>
        )}
      </section>
      {(thread.context !== null || thread.cost !== null) && (
        <section>
          <h2>Usage</h2>
          {thread.context !== null && (
            <>
              <p>
                Context <span className="time">{thread.context}% full</span>
              </p>
              <div className="meter" role="meter" aria-label="Context" aria-valuemin={0} aria-valuemax={100} aria-valuenow={thread.context}>
                <div style={{ width: `${thread.context}%` }} />
              </div>
            </>
          )}
          {thread.cost !== null && (
            <p title="An estimate at API prices, not what your plan charges">
              Cost at API prices <span className="time">{showCost(thread.cost)}</span>
            </p>
          )}
        </section>
      )}
      {related.map(
        ({ name, threads }) =>
          threads.length > 0 && (
            <section key={name}>
              <h2>{name}</h2>
              {threads.map((other) => (
                <button key={other.id} title={other.title} onClick={() => onSelect(other.id)}>
                  <ProviderIcon provider={other.cli} />
                  <span className="truncate">{other.title}</span>
                  {state.needsYou.includes(other.id) ? (
                    <span className="time needs-you">Approval</span>
                  ) : (
                    other.id in state.working && (
                      <span className="time working">
                        <Icon name="working" />
                        Working
                      </span>
                    )
                  )}
                </button>
              ))}
            </section>
          ),
      )}
      {(thread.editCount > 0 || thread.sessionId !== null) && (
        <section>
          {thread.editCount > 0 && (
            <button onClick={onChanges}>
              <Icon name="changes" />
              Changes
              <span className="time">
                {thread.editCount} {thread.editCount === 1 ? 'edit' : 'edits'}
              </span>
            </button>
          )}
          {thread.sessionId !== null && (
            <button title="Starts a new thread that knows what was said here" onClick={onHandOff}>
              <Icon name="handOff" />
              Hand off to a new thread
            </button>
          )}
        </section>
      )}
    </aside>
  )
}

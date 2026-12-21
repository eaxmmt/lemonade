import { useCallback, useEffect, useState } from 'react'
import { isBigNews, type ClaudeAccount, type ClaudeStatus, type State } from '../shared.ts'
import { ClaudeSetup } from './ClaudeSetup.tsx'
import { Conversation } from './Conversation.tsx'
import { describeError } from './errors.ts'
import { Icon, StudioMark } from './icons.tsx'
import { Panel } from './Panel.tsx'
import { Settings } from './Settings.tsx'
import { Sidebar } from './Sidebar.tsx'

export const SELECTED_KEY = 'selectedThread'
const PANEL_KEY = 'panel'

export function App() {
  const [state, setState] = useState<State>()
  const [selectedId, setSelectedId] = useState(() => localStorage.getItem(SELECTED_KEY))
  const [claude, setClaude] = useState<ClaudeAccount>()
  const [inSettings, setInSettings] = useState(false)
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem(PANEL_KEY) !== 'closed')
  const [error, setError] = useState<string>()

  /** Runs one change, then shows what was saved. Resolves to false if it failed. */
  const run = useCallback(async (change?: () => Promise<unknown>): Promise<boolean> => {
    try {
      await change?.()
      setState(await window.lemonade.getState())
      setError(undefined)
      return true
    } catch (cause) {
      setError(describeError(cause))
      return false
    }
  }, [])

  /** Loads what changed by itself. It leaves an error that's shown alone, because it's about something else. */
  const load = useCallback((read: () => Promise<unknown>) => void read().catch((cause: unknown) => setError(describeError(cause))), [])
  const refresh = useCallback(() => load(async () => setState(await window.lemonade.getState())), [load])

  const checkClaude = useCallback(async (): Promise<ClaudeStatus> => {
    const account = await window.lemonade.getClaude()
    setClaude(account)
    return account.status
  }, [])

  useEffect(() => void run(), [run])
  // Threads start and finish working on their own.
  useEffect(
    () =>
      window.lemonade.onTurn((event) => {
        if (isBigNews(event)) refresh()
      }),
    [refresh],
  )
  useEffect(() => window.lemonade.onApps(refresh), [refresh])
  useEffect(() => void run(checkClaude), [run, checkClaude])

  useEffect(() => window.lemonade.onOpenThread(select), [])

  function select(id: string): void {
    localStorage.setItem(SELECTED_KEY, id)
    setSelectedId(id)
    setInSettings(false)
    setError(undefined)
  }

  /** Makes a thread, and shows it. */
  async function open(create: () => Promise<string>): Promise<boolean> {
    let id = ''
    const created = await run(async () => (id = await create()))
    if (created) select(id)
    return created
  }

  /** Starts a thread in a group, which may have to be added first. */
  const startThread = (getGroupId: () => string | Promise<string>) => open(async () => window.lemonade.createThread(await getGroupId()))

  function toggleSettings(): void {
    setInSettings(!inSettings)
    setError(undefined)
    // The login may have changed outside Lemonade.
    if (!inSettings) void run(checkClaude)
  }

  function togglePanel(): void {
    localStorage.setItem(PANEL_KEY, panelOpen ? 'closed' : 'open')
    setPanelOpen(!panelOpen)
  }

  // Settings needs the room.
  const showPanel = panelOpen && !inSettings
  const shownId = inSettings ? null : selectedId
  const thread = state?.threads.find((thread) => thread.id === shownId)
  const group = state?.groups.find((group) => group.id === thread?.groupId)

  return (
    <div className={`app${showPanel ? ' panel-open' : ''}`}>
      {state && (
        <Sidebar
          state={state}
          selectedId={shownId}
          inSettings={inSettings}
          onSelect={select}
          onSettings={toggleSettings}
          onNewThread={startThread}
          run={run}
        />
      )}
      <main>
        <header className="titlebar">
          {inSettings && <h1>Settings</h1>}
          {thread && group && (
            <>
              <h1>{thread.title}</h1>
              <span className="muted truncate" title={group.folder}>
                {group.name}
              </span>
              {state?.usingStudio.includes(thread.id) && <StudioMark label="Using Roblox Studio" />}
            </>
          )}
          {thread && thread.sessionId !== null && (
            <button
              className="icon-button"
              title="Hand off to a new thread, which knows what was said here"
              aria-label="Hand off to a new thread"
              onClick={() => void open(() => window.lemonade.handOff(thread.id))}
            >
              <Icon name="handOff" />
            </button>
          )}
          {!inSettings && (
            <button
              className="icon-button"
              title={panelOpen ? 'Hide panel' : 'Show panel'}
              aria-label="Panel"
              aria-pressed={panelOpen}
              onClick={togglePanel}
            >
              <Icon name="panel" />
            </button>
          )}
        </header>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {claude && claude.status !== 'ready' && !inSettings && (thread?.cli ?? 'claude') === 'claude' && <ClaudeSetup status={claude.status} run={run} check={checkClaude} />}
        {inSettings && state && (
          <Settings
            working={Object.keys(state.working).join()}
            blenderOpen={state.blenderOpen}
            updates={state.updates}
            run={run}
            checkClaude={checkClaude}
            onClose={toggleSettings}
          />
        )}
        {thread && group && (
          <Conversation key={thread.id} thread={thread} group={group} continues={state?.threads.find(({ id }) => id === thread.continuesId)} run={run} load={load} onFailed={checkClaude} />
        )}
        {state && !inSettings && !thread && (
          <p className="empty">
            {state.groups.length === 0
              ? 'Open a place in Studio, or add a project in the sidebar, to get started.'
              : 'Pick a thread, or start a new one.'}
          </p>
        )}
      </main>
      {state && showPanel && <Panel state={state} thread={thread} group={group} run={run} load={load} onSelect={select} onNewThread={startThread} />}
    </div>
  )
}

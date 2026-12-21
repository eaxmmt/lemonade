import { useCallback, useEffect, useState } from 'react'
import type { ClaudeAccount, ClaudeStatus, State } from '../shared.ts'
import { ClaudeSetup } from './ClaudeSetup.tsx'
import { Conversation } from './Conversation.tsx'
import { Icon } from './icons.tsx'
import { Panel } from './Panel.tsx'
import { Settings } from './Settings.tsx'
import { Sidebar } from './Sidebar.tsx'

const SELECTED_KEY = 'selectedThread'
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
      setError(String(cause).replace(/^(.*Error invoking remote method '\w+': )?(Error: )?/, ''))
      return false
    }
  }, [])

  const checkClaude = useCallback(async (): Promise<ClaudeStatus> => {
    const account = await window.lemonade.getClaude()
    setClaude(account)
    return account.status
  }, [])

  useEffect(() => void run(), [run])
  // Threads start and finish working on their own. Drafts don't change the sidebar.
  useEffect(
    () =>
      window.lemonade.onTurn(async ({ draft }) => {
        if (draft === undefined) setState(await window.lemonade.getState())
      }),
    [],
  )
  useEffect(() => window.lemonade.onPlaces(async () => setState(await window.lemonade.getState())), [])
  useEffect(() => void run(checkClaude), [run, checkClaude])

  useEffect(() => window.lemonade.onOpenThread(select), [])

  function select(id: string): void {
    localStorage.setItem(SELECTED_KEY, id)
    setSelectedId(id)
    setInSettings(false)
  }

  function toggleSettings(): void {
    setInSettings(!inSettings)
    // The login may have changed outside Lemonade.
    if (!inSettings) void run(checkClaude)
  }

  function togglePanel(): void {
    localStorage.setItem(PANEL_KEY, panelOpen ? 'closed' : 'open')
    setPanelOpen(!panelOpen)
  }

  const shownId = inSettings ? null : selectedId
  const thread = state?.threads.find((thread) => thread.id === shownId)
  const group = state?.groups.find((group) => group.id === thread?.groupId)

  return (
    <div className={`app${panelOpen ? ' panel-open' : ''}`}>
      {state && (
        <Sidebar
          state={state}
          selectedId={shownId}
          inSettings={inSettings}
          onSelect={select}
          onSettings={toggleSettings}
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
              <button
                className="text-button"
                onClick={() => run(() => window.lemonade.setSettled(thread.id, thread.settledAt === null))}
              >
                <Icon name={thread.settledAt === null ? 'check' : 'undo'} />
                {thread.settledAt === null ? 'Settle' : 'Unsettle'}
              </button>
            </>
          )}
          <button
            className="icon-button"
            title={panelOpen ? 'Hide panel' : 'Show panel'}
            aria-label="Panel"
            aria-pressed={panelOpen}
            onClick={togglePanel}
          >
            <Icon name="panel" />
          </button>
        </header>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {claude && claude.status !== 'ready' && <ClaudeSetup status={claude.status} run={run} check={checkClaude} />}
        {inSettings && state && (
          <Settings
            claude={claude}
            working={Object.keys(state.working).length > 0}
            run={run}
            onSignedOut={checkClaude}
          />
        )}
        {thread && group && (
          <Conversation key={thread.id} threadId={thread.id} group={group} run={run} onFailed={checkClaude} />
        )}
        {state && !inSettings && !thread && (
          <p className="empty">
            {state.groups.length === 0
              ? 'Open a place in Studio, or add a project in the sidebar, to get started.'
              : 'Pick a thread, or start a new one.'}
          </p>
        )}
      </main>
      {state && panelOpen && <Panel state={state} thread={thread} group={group} run={run} />}
    </div>
  )
}

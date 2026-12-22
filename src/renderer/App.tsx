import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import { isBigNews, type ClaudeAccount, type ClaudeStatus, type State } from '../shared.ts'
import { loadAgents } from './agentData.ts'
import { ClaudeSetup } from './ClaudeSetup.tsx'
import { Conversation } from './Conversation.tsx'
import { describeError } from './errors.ts'
import { GroupBadge, Icon, StudioMark } from './icons.tsx'
import { Panel } from './Panel.tsx'
import { Settings } from './Settings.tsx'
import { Sidebar } from './Sidebar.tsx'
import { Skills } from './Skills.tsx'
import { step, visit, type Trail } from './trail.ts'

export const SELECTED_KEY = 'selectedThread'
const SIDEBAR_KEY = 'sidebar'
const PANEL_KEY = 'panel'
const LOOK_EVERY = 60 * 60_000

const PAGES = { settings: 'Settings', skills: 'Skills' }
export type Page = keyof typeof PAGES

export function App() {
  const [state, setState] = useState<State>()
  const [trail, setTrail] = useState<Trail>(() => {
    const saved = localStorage.getItem(SELECTED_KEY)
    return saved ? { ids: [saved], at: 0 } : { ids: [], at: -1 }
  })
  const selectedId = trail.ids[trail.at]
  const [claude, setClaude] = useState<ClaudeAccount>()
  /** What's shown in place of the thread. */
  const [page, setPage] = useState<Page | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(() => localStorage.getItem(SIDEBAR_KEY) !== 'closed')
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

  // New models come out while Lemonade is open, and with updates to the agents.
  const updates = state?.updates.map(({ agent, version }) => agent + version).join()
  useEffect(() => {
    if (updates === undefined) return
    void loadAgents()
    const timer = setInterval(() => void loadAgents(), LOOK_EVERY)
    return () => clearInterval(timer)
  }, [updates])

  const select = useCallback((id: string) => {
    localStorage.setItem(SELECTED_KEY, id)
    setTrail((trail) => visit(trail, id))
    setPage(null)
    setError(undefined)
  }, [])

  /** Goes along the threads that were shown. From a page, going back returns to the thread it covers. */
  function goTo(next: Trail | null): void {
    if (!next) return
    select(next.ids[next.at]!)
    setTrail(next)
  }
  const back = page && selectedId ? trail : step(trail, -1)
  const forward = page ? null : step(trail, 1)

  useEffect(() => window.lemonade.onOpenThread(select), [select])

  /** Makes a thread, and shows it. */
  async function open(create: () => Promise<string>): Promise<boolean> {
    let id = ''
    const created = await run(async () => (id = await create()))
    if (created) select(id)
    return created
  }

  /** Starts a thread in a group, which may have to be added first. */
  const startThread = (getGroupId: () => string | Promise<string>) => open(async () => window.lemonade.createThread(await getGroupId()))

  /** Opens a page, or closes it if it's open. */
  function togglePage(next: Page): void {
    setPage(page === next ? null : next)
    setError(undefined)
    // The login may have changed outside Lemonade.
    if (next === 'settings' && page !== next) void run(checkClaude)
  }

  function toggleSidebar(): void {
    localStorage.setItem(SIDEBAR_KEY, sidebarOpen ? 'closed' : 'open')
    setSidebarOpen(!sidebarOpen)
  }

  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    // AltGr counts as Ctrl and Alt, and types characters such as brackets.
    if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return
    const action = { b: toggleSidebar, '[': () => goTo(back), ']': () => goTo(forward) }[event.key.toLowerCase()]
    if (!action) return
    event.preventDefault()
    action()
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onShortcut(event)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  function togglePanel(): void {
    localStorage.setItem(PANEL_KEY, panelOpen ? 'closed' : 'open')
    setPanelOpen(!panelOpen)
  }

  // Pages need the room.
  const showPanel = panelOpen && !page
  const shownId = page ? null : (selectedId ?? null)
  const thread = state?.threads.find((thread) => thread.id === shownId)
  const group = state?.groups.find((group) => group.id === thread?.groupId)

  return (
    <div className={`app${showPanel ? ' panel-open' : ''}`}>
      {state && sidebarOpen && (
        <Sidebar
          state={state}
          selectedId={shownId}
          page={page}
          onSelect={select}
          onPage={togglePage}
          onNewThread={startThread}
          onHide={toggleSidebar}
          onBack={back && (() => goTo(back))}
          onForward={forward && (() => goTo(forward))}
          run={run}
        />
      )}
      <main>
        <header className="titlebar">
          {!sidebarOpen && (
            <button className="icon-button" title="Show sidebar (Ctrl+B)" aria-label="Show sidebar" onClick={toggleSidebar}>
              <Icon name="sidebar" />
            </button>
          )}
          {page && <h1>{PAGES[page]}</h1>}
          {thread && group && (
            <>
              <GroupBadge name={group.name} />
              <span className="title-group truncate" title={group.folder}>
                {group.name}
              </span>
              <span className="title-slash" aria-hidden="true">
                /
              </span>
              <h1 title={thread.title}>{thread.title}</h1>
              {state?.usingStudio.includes(thread.id) && <StudioMark label="Using Roblox Studio" />}
            </>
          )}
          <span className="titlebar-gap" />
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
          {!page && (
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
        {claude && claude.status !== 'ready' && !page && (thread?.cli ?? 'claude') === 'claude' && <ClaudeSetup status={claude.status} run={run} check={checkClaude} />}
        {page === 'skills' && <Skills run={run} load={load} onClose={() => togglePage('skills')} />}
        {page === 'settings' && state && (
          <Settings
            working={Object.keys(state.working).join()}
            blenderOpen={state.blenderOpen}
            updates={state.updates}
            run={run}
            checkClaude={checkClaude}
            onClose={() => togglePage('settings')}
          />
        )}
        {thread && group && (
          <Conversation key={thread.id} thread={thread} group={group} continues={state?.threads.find(({ id }) => id === thread.continuesId)} parent={state?.threads.find(({ id }) => id === thread.parentId)} onSelect={select} run={run} load={load} onFailed={checkClaude} />
        )}
        {state && !page && !thread && (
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

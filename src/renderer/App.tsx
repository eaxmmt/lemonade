import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import { isBigNews, type ClaudeAccount, type ClaudeStatus, type State } from '../shared.ts'
import { loadAgents } from './agentData.ts'
import { ClaudeSetup } from './ClaudeSetup.tsx'
import { Conversation } from './Conversation.tsx'
import { describeError } from './errors.ts'
import { GroupBadge, Icon, StudioMark } from './icons.tsx'
import { Panel } from './Panel.tsx'
import { openTab, parseLayout, type Layout } from './panelLayout.ts'
import { Settings } from './Settings.tsx'
import { Sidebar } from './Sidebar.tsx'
import { Skills } from './Skills.tsx'
import { DETAILS_ID, ThreadDetails } from './ThreadDetails.tsx'
import { step, visit, type Trail } from './trail.ts'

export const SELECTED_KEY = 'selectedThread'
const SIDEBAR_KEY = 'sidebar'
const PANEL_KEY = 'panel'
const LAYOUT_KEY = 'panelLayout'
const DETAILS_KEY = 'details'
/** How wide the conversation has to be for the details to go next to it. */
const DETAILS_ROOM = 900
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
  const [layout, setLayout] = useState(() => parseLayout(localStorage.getItem(LAYOUT_KEY)))
  const [detailsOpen, setDetailsOpen] = useState(() => localStorage.getItem(DETAILS_KEY) !== 'closed')
  const [roomy, setRoomy] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const [error, setError] = useState<string>()

  /** Runs one change, then shows what was saved. Resolves to false if it failed. */
  const run = useCallback(async (change?: () => Promise<unknown>): Promise<boolean> => {
    try {
      await change?.()
    } catch (cause) {
      setError(describeError(cause))
      return false
    }
    try {
      setState(await window.lemonade.getState())
      setError(undefined)
    } catch (cause) {
      // The change itself worked, so it mustn't look like it can be tried again.
      setError(describeError(cause))
    }
    return true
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
    // The panel would cover it.
    setMaximized(false)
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

  function togglePanel(): void {
    localStorage.setItem(PANEL_KEY, panelOpen ? 'closed' : 'open')
    setPanelOpen(!panelOpen)
    setMaximized(false)
  }

  function toggleDetails(): void {
    // Without room, it's a popover, which starts closed each time.
    if (!roomy) return void document.getElementById(DETAILS_ID)?.togglePopover()
    localStorage.setItem(DETAILS_KEY, detailsOpen ? 'closed' : 'open')
    setDetailsOpen(!detailsOpen)
  }

  /** Follows how much room the conversation has. */
  const measure = useCallback((main: HTMLElement | null) => {
    if (!main) return
    const observer = new ResizeObserver(() => setRoomy(main.clientWidth >= DETAILS_ROOM))
    observer.observe(main)
    return () => observer.disconnect()
  }, [])

  function changeLayout(next: Layout): void {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(next))
    setLayout(next)
  }

  // Pages need the room.
  const showPanel = panelOpen && !page
  const shownId = page ? null : (selectedId ?? null)
  const thread = state?.threads.find((thread) => thread.id === shownId)
  const group = state?.groups.find((group) => group.id === thread?.groupId)

  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    // AltGr counts as Ctrl and Alt, and types characters such as brackets.
    if (!event.ctrlKey || event.metaKey || event.getModifierState('AltGraph')) return
    const shortcut = `${event.altKey ? 'alt ' : ''}${event.shiftKey ? 'shift ' : ''}${event.key.toLowerCase()}`
    const action = { b: toggleSidebar, 'alt b': page ? undefined : togglePanel, 'shift b': thread && toggleDetails, '[': () => goTo(back), ']': () => goTo(forward) }[shortcut]
    if (!action) return
    event.preventDefault()
    action()
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onShortcut(event)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  function showChanges(): void {
    changeLayout(openTab(layout, 'changes'))
    if (!panelOpen) togglePanel()
  }

  const showDetails = thread && group && (!roomy || detailsOpen)
  const sidebarButton = !sidebarOpen && (
    <button className="icon-button" title="Show sidebar (Ctrl+B)" aria-label="Show sidebar" onClick={toggleSidebar}>
      <Icon name="sidebar" />
    </button>
  )
  const panelButton = (
    <button
      className="icon-button"
      title={`${panelOpen ? 'Hide' : 'Show'} panel (Ctrl+Alt+B)`}
      aria-label="Panel"
      aria-pressed={panelOpen}
      onClick={togglePanel}
    >
      <Icon name="panel" />
    </button>
  )

  return (
    <div className="app">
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
      <div className={`workspace${showPanel ? ' panel-open' : ''}${showPanel && maximized ? ' maximized' : ''}`}>
        <main ref={measure} className={showDetails && roomy ? 'with-details' : undefined} inert={showPanel && maximized}>
          <header className="titlebar">
            {sidebarButton}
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
            {thread && (
              <button
                className="icon-button details-button"
                title="Thread details (Ctrl+Shift+B)"
                aria-label="Thread details"
                {...(roomy ? { 'aria-pressed': detailsOpen, onClick: toggleDetails } : { popoverTarget: DETAILS_ID })}
              >
                <Icon name="details" />
              </button>
            )}
            {!page && !panelOpen && panelButton}
          </header>
          {showDetails && (
            <ThreadDetails
              key={`${thread.id} ${roomy}`}
              state={state!}
              thread={thread}
              group={group}
              popover={!roomy}
              onSelect={select}
              onChanges={showChanges}
              onHandOff={() => void open(() => window.lemonade.handOff(thread.id))}
            />
          )}
          <div className="main-body">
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
          </div>
        </main>
        {state && showPanel && (
          <Panel
            state={state}
            thread={thread}
            group={group}
            layout={layout}
            onLayout={changeLayout}
            maximized={maximized}
            onMaximize={() => setMaximized(!maximized)}
            sidebarButton={maximized && sidebarButton}
            panelButton={panelButton}
            run={run}
            load={load}
            onSelect={select}
            onNewThread={startThread}
          />
        )}
      </div>
    </div>
  )
}

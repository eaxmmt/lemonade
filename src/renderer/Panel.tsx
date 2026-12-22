import { useEffect, useEffectEvent, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { Group, State, Thread } from '../shared.ts'
import { Vault } from './Vault.tsx'
import { Changes } from './Changes.tsx'
import { Connections } from './Connections.tsx'
import { Icon, type IconName } from './icons.tsx'
import { OpenPlaces } from './OpenPlaces.tsx'
import { ALL_TABS, closeTab, moveBelow, moveUp, openTab, TABS, type Layout, type Tab } from './panelLayout.ts'
import { ResizeHandle } from './ResizeHandle.tsx'

type Run = (change: () => Promise<unknown>) => Promise<boolean>

interface Props {
  state: State
  /** The one that's shown, with its group. */
  thread: Thread | undefined
  group: Group | undefined
  layout: Layout
  onLayout: (layout: Layout) => void
  /** It covers the conversation. */
  maximized: boolean
  onMaximize: () => void
  /** The button that shows the sidebar, when it's hidden and nothing else has room for it. */
  sidebarButton: ReactNode
  /** The button that hides the panel. */
  panelButton: ReactNode
  run: Run
  load: (read: () => Promise<unknown>) => void
  onSelect: (threadId: string) => void
  onNewThread: (getGroupId: () => string | Promise<string>) => Promise<boolean>
}

const ICONS: Record<Tab, IconName> = { changes: 'changes', vault: 'book', connections: 'link' }
/** Opens each tab from the empty panel. */
const KEYS: Record<Tab, string> = { changes: 'D', vault: 'V', connections: 'C' }

/** The upper half's share of the height. */
const SHARE_KEY = 'panelShare'

/** The right side of the window, for what's going on around the threads. It can be split to show two tabs at once. */
export function Panel({ state, thread, group, layout, onLayout, maximized, onMaximize, sidebarButton, panelButton, run, load, onSelect, onNewThread }: Props) {
  const { tabs, active, below } = layout
  const [share, setShare] = useState(() => Number(localStorage.getItem(SHARE_KEY)) || 0.5)
  const closed = ALL_TABS.filter((tab) => tab !== below && !tabs.includes(tab))

  function resize(next: number): void {
    const kept = Math.max(0.15, Math.min(0.85, next))
    localStorage.setItem(SHARE_KEY, String(kept))
    setShare(kept)
  }

  const bodies: Record<Tab, () => ReactNode> = {
    changes: () =>
      thread && group ? (
        <Changes key={thread.id} threadId={thread.id} group={group} load={load} />
      ) : (
        <p className="muted">Pick a thread to see what it changed.</p>
      ),
    vault: () => <Vault threadId={thread?.id} run={run} />,
    connections: () => <Connections state={state} onSelect={onSelect} onNewThread={onNewThread} />,
  }

  return (
    <aside className="panel" aria-label="Panel">
      {!maximized && <ResizeHandle side="panel" />}
      <header className="titlebar">
        {sidebarButton}
        <div className="tabs" role="group" aria-label="Open tabs">
          {tabs.map((tab) => (
            <div key={tab} className="tab" onAuxClick={(event) => event.button === 1 && onLayout(closeTab(layout, tab))}>
              <button className="tab-name" title={TABS[tab]} aria-pressed={tab === active} onClick={() => onLayout(openTab(layout, tab))}>
                <Icon name={ICONS[tab]} />
                <span className="truncate">{TABS[tab]}</span>
              </button>
              <button className="tab-close" title="Close" aria-label={`Close ${TABS[tab]}`} onClick={() => onLayout(closeTab(layout, tab))}>
                <Icon name="close" />
              </button>
            </div>
          ))}
        </div>
        {tabs.length > 0 && closed.length > 0 && (
          <>
            <button className="icon-button add-tab" title="Open a tab" aria-label="Open a tab" popoverTarget="tab-menu">
              <Icon name="plus" />
            </button>
            <div id="tab-menu" className="tab-menu" popover="auto" role="dialog" aria-label="Open a tab">
              {closed.map((tab) => (
                <button key={tab} onClick={() => onLayout(openTab(layout, tab))}>
                  <Icon name={ICONS[tab]} /> {TABS[tab]}
                </button>
              ))}
            </div>
          </>
        )}
        <span className="titlebar-gap" />
        {active && (
          <button
            className="icon-button"
            title={`Move ${TABS[active]} to the lower half, to see two tabs at once`}
            aria-label="Split panel"
            onClick={() => onLayout(moveBelow(layout, active))}
          >
            <Icon name="split" />
          </button>
        )}
        <button
          className="icon-button"
          title={maximized ? 'Restore panel size' : 'Maximize panel'}
          aria-label="Maximize panel"
          aria-pressed={maximized}
          onClick={onMaximize}
        >
          <Icon name={maximized ? 'restore' : 'maximize'} />
        </button>
        {panelButton}
      </header>
      <div className="panel-body" style={below ? grow(share) : undefined}>
        {active ? bodies[active]() : <Launcher tabs={closed} onOpen={(tab) => onLayout(openTab(layout, tab))} />}
      </div>
      {below && (
        <>
          <SplitHandle share={share} onResize={resize} />
          <header className="split-header">
            <Icon name={ICONS[below]} />
            <h2>{TABS[below]}</h2>
            <button className="icon-button" title="Move back up" aria-label={`Move ${TABS[below]} back up`} onClick={() => onLayout(moveUp(layout))}>
              <Icon name="send" />
            </button>
            <button className="icon-button" title="Close" aria-label={`Close ${TABS[below]}`} onClick={() => onLayout(closeTab(layout, below))}>
              <Icon name="close" />
            </button>
          </header>
          <div className="panel-body" style={grow(1 - share)}>
            {bodies[below]()}
          </div>
        </>
      )}
      {/* Connections already says all of this. */}
      {active !== 'connections' && below !== 'connections' && (
        <OpenPlaces open={state.open} blenderOpen={state.blenderOpen} groups={state.groups} threads={state.threads} onNewThread={onNewThread} />
      )}
    </aside>
  )
}

const grow = (share: number): CSSProperties => ({ flexGrow: share })

/** Shown while no tab is open. Each one has a key, for when nothing is being typed in. */
function Launcher({ tabs, onOpen }: { tabs: Tab[]; onOpen: (tab: Tab) => void }) {
  const onKey = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
    if ((event.target as Element).closest?.('input, textarea, select, [popover]')) return
    const tab = tabs.find((tab) => KEYS[tab] === event.key.toUpperCase())
    if (!tab) return
    event.preventDefault()
    onOpen(tab)
  })
  useEffect(() => {
    const listen = (event: globalThis.KeyboardEvent) => onKey(event)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  return (
    <div className="launcher">
      <h2>Open a tab</h2>
      {tabs.map((tab) => (
        <button key={tab} aria-keyshortcuts={KEYS[tab]} onClick={() => onOpen(tab)}>
          <Icon name={ICONS[tab]} />
          {TABS[tab]}
          <kbd>{KEYS[tab]}</kbd>
        </button>
      ))}
    </div>
  )
}

/** The edge between the halves. Drag it, use the arrow keys, or double-click for equal halves. */
function SplitHandle({ share, onResize }: { share: number; onResize: (share: number) => void }) {
  function onPointerMove({ currentTarget: handle, pointerId, clientY }: PointerEvent<HTMLDivElement>): void {
    if (!handle.hasPointerCapture(pointerId)) return
    const bodies = [...handle.parentElement!.querySelectorAll('.panel-body')]
    const [upper, lower] = bodies.map((body) => body.getBoundingClientRect())
    // Only what's left after each half's padding is shared.
    const { paddingTop, paddingBottom } = getComputedStyle(bodies[0]!)
    const padding = parseFloat(paddingTop) + parseFloat(paddingBottom)
    onResize((clientY - upper!.top - padding) / (upper!.height + lower!.height - 2 * padding))
  }

  function onKeyDown(event: KeyboardEvent): void {
    const step = { ArrowUp: -0.05, ArrowDown: 0.05 }[event.key]
    if (!step) return
    event.preventDefault()
    onResize(share + step)
  }

  return (
    <div
      className="split-handle"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize halves"
      aria-valuenow={Math.round(share * 100)}
      tabIndex={0}
      onPointerDown={(event) => event.button === 0 && event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={onPointerMove}
      onDoubleClick={() => onResize(0.5)}
      onKeyDown={onKeyDown}
    />
  )
}

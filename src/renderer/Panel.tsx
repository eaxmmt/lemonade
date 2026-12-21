import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { Group, State, Thread } from '../shared.ts'
import { Vault } from './Vault.tsx'
import { Changes } from './Changes.tsx'
import { Connections } from './Connections.tsx'
import { Icon } from './icons.tsx'
import { OpenPlaces } from './OpenPlaces.tsx'
import { ResizeHandle } from './ResizeHandle.tsx'

type Run = (change: () => Promise<unknown>) => Promise<boolean>

interface Props {
  state: State
  /** The one that's shown, with its group. */
  thread: Thread | undefined
  group: Group | undefined
  run: Run
  load: (read: () => Promise<unknown>) => void
  onSelect: (threadId: string) => void
  onNewThread: (getGroupId: () => string | Promise<string>) => Promise<boolean>
}

const TABS = { changes: 'Changes', vault: 'Vault', connections: 'Connections' }
type Tab = keyof typeof TABS
const NAMES = Object.keys(TABS) as Tab[]

const TAB_KEY = 'panelTab'
/** The lower half's tab, while the panel is split. */
const SPLIT_KEY = 'panelSplit'
/** The upper half's share of the height. */
const SHARE_KEY = 'panelShare'

function loadTab(key: string): Tab | undefined {
  const saved = localStorage.getItem(key)
  return NAMES.find((name) => name === saved)
}

/** The right side of the window, for what's going on around the threads. It can be split to show two tabs at once. */
export function Panel({ state, thread, group, run, load, onSelect, onNewThread }: Props) {
  const [top, setTop] = useState<Tab>(() => loadTab(TAB_KEY) ?? 'changes')
  const [bottom, setBottom] = useState<Tab | null>(() => loadTab(SPLIT_KEY) ?? null)
  const [share, setShare] = useState(() => Number(localStorage.getItem(SHARE_KEY)) || 0.5)

  function show(top: Tab, bottom: Tab | null): void {
    localStorage.setItem(TAB_KEY, top)
    if (bottom) localStorage.setItem(SPLIT_KEY, bottom)
    else localStorage.removeItem(SPLIT_KEY)
    setTop(top)
    setBottom(bottom)
  }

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
      <ResizeHandle side="panel" />
      <header className="titlebar">
        {/* Picking what the other half shows trades places with it. */}
        <Tabs label={bottom ? 'Upper half' : 'Panel'} tab={top} onPick={(tab) => show(tab, tab === bottom ? top : bottom)} />
        {!bottom && (
          <button
            className="icon-button"
            title="Split, to see two tabs at once"
            aria-label="Split panel"
            onClick={() => show(top, top === 'connections' ? 'changes' : 'connections')}
          >
            <Icon name="split" />
          </button>
        )}
      </header>
      <div className="panel-body" style={bottom ? grow(share) : undefined}>
        {bodies[top]()}
      </div>
      {bottom && (
        <>
          <SplitHandle share={share} onResize={resize} />
          <header className="split-header">
            <Tabs label="Lower half" tab={bottom} onPick={(tab) => show(tab === top ? bottom : top, tab)} />
            <button className="icon-button" title="Close split" aria-label="Close split" onClick={() => show(top, null)}>
              <Icon name="close" />
            </button>
          </header>
          <div className="panel-body" style={grow(1 - share)}>
            {bodies[bottom]()}
          </div>
        </>
      )}
      {/* Connections already says all of this. */}
      {top !== 'connections' && bottom !== 'connections' && (
        <OpenPlaces open={state.open} blenderOpen={state.blenderOpen} groups={state.groups} threads={state.threads} onNewThread={onNewThread} />
      )}
    </aside>
  )
}

const grow = (share: number): CSSProperties => ({ flexGrow: share })

function Tabs({ label, tab, onPick }: { label: string; tab: Tab; onPick: (tab: Tab) => void }) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {NAMES.map((name) => (
        <button key={name} aria-pressed={name === tab} onClick={() => onPick(name)}>
          {TABS[name]}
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

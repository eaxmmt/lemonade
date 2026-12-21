import { useState } from 'react'
import type { Group, State, Thread } from '../shared.ts'
import { useAgentData } from './agentData.ts'
import { Vault } from './Vault.tsx'
import { Changes } from './Changes.tsx'
import { Integrations } from './Integrations.tsx'
import { OpenPlaces } from './OpenPlaces.tsx'
import { ResizeHandle } from './ResizeHandle.tsx'
import { Usage } from './Usage.tsx'
import { showCost } from './usageData.ts'

type Run = (change: () => Promise<unknown>) => Promise<boolean>

interface Props {
  state: State
  /** The one that's shown, with its group. */
  thread: Thread | undefined
  group: Group | undefined
  run: Run
  onSelect: (threadId: string) => void
  onNewThread: (getGroupId: () => string | Promise<string>) => Promise<boolean>
}

const TAB_KEY = 'panelTab'
const TABS = { changes: 'Changes', vault: 'Vault', usage: 'Usage', integrations: 'Integrations' }
type Tab = keyof typeof TABS

/** The right side of the window, for what's going on around the threads. */
export function Panel({ state, thread, group, run, onSelect, onNewThread }: Props) {
  const [tab, setTab] = useState<Tab>(() => {
    const saved = localStorage.getItem(TAB_KEY)
    return saved === 'vault' || saved === 'usage' || saved === 'integrations' ? saved : 'changes'
  })

  function show(tab: Tab): void {
    localStorage.setItem(TAB_KEY, tab)
    setTab(tab)
  }

  return (
    <aside className="panel" aria-label="Panel">
      <ResizeHandle side="panel" />
      <header className="titlebar">
        <div className="tabs" role="group" aria-label="Panel">
          {(Object.keys(TABS) as Tab[]).map((name) => (
            <button key={name} aria-pressed={name === tab} onClick={() => show(name)}>
              {TABS[name]}
            </button>
          ))}
        </div>
      </header>
      <div className="panel-body">
        {tab === 'vault' && <Vault threadId={thread?.id} run={run} />}
        {tab === 'usage' && <PanelUsage thread={thread} working={Object.keys(state.working).join()} />}
        {tab === 'changes' &&
          (thread && group ? (
            <Changes key={thread.id} threadId={thread.id} group={group} run={run} />
          ) : (
            <p className="muted">Pick a thread to see what it changed.</p>
          ))}
        {tab === 'integrations' && <Integrations state={state} onSelect={onSelect} onNewThread={onNewThread} />}
      </div>
      {/* Integrations already says all of this. */}
      {tab !== 'integrations' && (
        <OpenPlaces open={state.open} blenderOpen={state.blenderOpen} groups={state.groups} threads={state.threads} onNewThread={onNewThread} />
      )}
    </aside>
  )
}

/** Changes to `working` mean a thread started or stopped, so more was used. */
function PanelUsage({ thread, working }: { thread: Thread | undefined; working: string }) {
  const data = useAgentData(working)
  return (
    <>
      {thread?.cost != null && (
        <p className="muted">
          This thread: {thread.context !== null && `context ${thread.context}% full, `}
          {showCost(thread.cost)} at API prices
        </p>
      )}
      <Usage data={data} />
    </>
  )
}

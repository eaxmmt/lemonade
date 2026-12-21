import { useState } from 'react'
import type { Group, State, Thread } from '../shared.ts'
import { Changes } from './Changes.tsx'
import { OpenPlaces } from './OpenPlaces.tsx'
import { ResizeHandle } from './ResizeHandle.tsx'
import { Usage } from './Usage.tsx'

type Run = (change: () => Promise<unknown>) => Promise<boolean>

interface Props {
  state: State
  /** The one that's shown, with its group. */
  thread: Thread | undefined
  group: Group | undefined
  run: Run
}

const TAB_KEY = 'panelTab'
const TABS = { changes: 'Changes', usage: 'Usage' }
type Tab = keyof typeof TABS

/** The right side of the window, for what's going on around the threads. */
export function Panel({ state, thread, group, run }: Props) {
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem(TAB_KEY) === 'usage' ? 'usage' : 'changes'))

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
        {tab === 'usage' && <Usage thread={thread} working={Object.keys(state.working).join()} />}
        {tab === 'changes' &&
          (thread && group ? (
            <Changes key={thread.id} threadId={thread.id} group={group} run={run} />
          ) : (
            <p className="muted">Pick a thread to see what it changed.</p>
          ))}
      </div>
      <OpenPlaces open={state.open} blenderOpen={state.blenderOpen} groups={state.groups} run={run} />
    </aside>
  )
}

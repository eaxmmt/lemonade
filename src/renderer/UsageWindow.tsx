import { useEffect, useState } from 'react'
import { isBigNews, type State } from '../shared.ts'
import { refreshAgents, useAgentData } from './agentData.ts'
import { SELECTED_KEY } from './App.tsx'
import { Icon } from './icons.tsx'
import { restorePalette } from './ThemePicker.tsx'
import { Usage } from './Usage.tsx'
import { showCost } from './usageData.ts'

/** The little window that shows what the agents have used, starting with the thread in the main window. */
export function UsageWindow() {
  const [state, setState] = useState<State>()
  const [selectedId, setSelectedId] = useState(() => localStorage.getItem(SELECTED_KEY))
  // Changes when a thread starts or stops, so more was used.
  const data = useAgentData(Object.keys(state?.working ?? {}).join())
  const thread = state?.threads.find((thread) => thread.id === selectedId)

  useEffect(() => {
    // Without it, only the line about the thread is missing.
    const refresh = () => void window.lemonade.getState().then(setState, () => {})
    /** The main window picked another thread or theme. */
    function onStorage(): void {
      setSelectedId(localStorage.getItem(SELECTED_KEY))
      restorePalette()
      refresh()
    }
    refresh()
    window.addEventListener('storage', onStorage)
    const stop = window.lemonade.onTurn((event) => {
      if (isBigNews(event)) refresh()
    })
    return () => {
      window.removeEventListener('storage', onStorage)
      stop()
    }
  }, [])

  return (
    <div className="usage-window">
      <header className="titlebar">
        <h1>Usage</h1>
        <span className="titlebar-gap" />
        <button className="text-button" disabled={data.checking} onClick={() => refreshAgents()}>
          <Icon name="refresh" /> {data.checking ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>
      <section className="settings" aria-label="Usage">
        <div>
          {thread?.cost != null && (
            <p className="muted thread-usage">
              {thread.title}: {thread.context !== null && `context ${thread.context}% full, `}
              {showCost(thread.cost)} at API prices
            </p>
          )}
          <Usage data={data} />
        </div>
      </section>
    </div>
  )
}

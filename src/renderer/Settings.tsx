import { useState } from 'react'
import type { AgentUpdate, ClaudeStatus } from '../shared.ts'
import { refreshAgents, useAgentData } from './agentData.ts'
import { BlenderSetup } from './BlenderSetup.tsx'
import { Icon } from './icons.tsx'
import { Providers } from './Providers.tsx'
import { ThemePicker } from './ThemePicker.tsx'

const STREAMER_KEY = 'streamerMode'

interface Props {
  /** The IDs of the working threads, joined. */
  working: string
  blenderOpen: boolean
  updates: AgentUpdate[]
  run: (change: () => Promise<unknown>) => Promise<boolean>
  /** Looks at Claude Code again, for the rest of the window. */
  checkClaude: () => Promise<ClaudeStatus>
  onClose: () => void
}

/** The agents' accounts, with the other settings below. */
export function Settings({ working, blenderOpen, updates, run, checkClaude, onClose }: Props) {
  const data = useAgentData(`${working} ${updates.map(({ agent }) => agent).join()}`)
  // On until it's turned off, so an email never shows by surprise.
  const [streamer, setStreamer] = useState(() => localStorage.getItem(STREAMER_KEY) !== 'off')

  function toggleStreamer(): void {
    localStorage.setItem(STREAMER_KEY, streamer ? 'off' : 'on')
    setStreamer(!streamer)
  }

  return (
    <section className="settings" aria-label="Settings">
      <div>
        <header>
          <h2>Providers</h2>
          <button className="switch" role="switch" aria-checked={streamer} title="Blurs account emails" onClick={toggleStreamer}>
            Streamer mode <i />
          </button>
          <button className="text-button" disabled={data.checking} onClick={() => refreshAgents()}>
            <Icon name="refresh" /> {data.checking ? 'Refreshing…' : 'Refresh'}
          </button>
          <button className="icon-button" title="Close settings" aria-label="Close settings" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <Providers data={data} updates={updates} streamer={streamer} working={working !== ''} run={run} checkClaude={checkClaude} />
        <h2>Tools</h2>
        <BlenderSetup open={blenderOpen} run={run} />
        <h2>Appearance</h2>
        <ThemePicker run={run} />
      </div>
    </section>
  )
}

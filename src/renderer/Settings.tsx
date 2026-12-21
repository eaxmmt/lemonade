import { useState } from 'react'
import type { ClaudeAccount } from '../shared.ts'
import { BlenderSetup } from './BlenderSetup.tsx'
import { ProviderIcon } from './icons.tsx'
import { PROVIDERS, type Provider } from './models.ts'
import { ThemePicker } from './ThemePicker.tsx'

const STREAMER_KEY = 'streamerMode'

interface Props {
  /** Undefined until Claude Code has been asked. */
  claude: ClaudeAccount | undefined
  /** Whether any thread is working. */
  working: boolean
  blenderOpen: boolean
  run: (change: () => Promise<unknown>) => Promise<boolean>
  onSignedOut: () => Promise<unknown>
}

/** Every provider on the left with the picked one's account on the right, and the other settings below. */
export function Settings({ claude, working, blenderOpen, run, onSignedOut }: Props) {
  const [provider, setProvider] = useState<Provider>('claude')
  // On until it's turned off, so an email never shows by surprise.
  const [streamer, setStreamer] = useState(() => localStorage.getItem(STREAMER_KEY) !== 'off')
  const [signingOut, setSigningOut] = useState(false)

  const states: Record<Provider, string> = { claude: describe(claude), codex: 'Not connected yet' }
  const account = provider === 'claude' && claude?.status === 'ready' ? claude : undefined

  function toggleStreamer(): void {
    localStorage.setItem(STREAMER_KEY, streamer ? 'off' : 'on')
    setStreamer(!streamer)
  }

  async function signOut(): Promise<void> {
    setSigningOut(true)
    await run(async () => {
      await window.lemonade.signOut()
      await onSignedOut()
    })
    setSigningOut(false)
  }

  return (
    <section className="settings" aria-label="Settings">
      <header>
        <h2>Providers</h2>
        <button className="switch" role="switch" aria-checked={streamer} title="Blurs account emails" onClick={toggleStreamer}>
          Streamer mode <i />
        </button>
      </header>
      <div className="providers">
        <div className="provider-list">
          {(Object.keys(PROVIDERS) as Provider[]).map((id) => (
            <button key={id} aria-pressed={id === provider} onClick={() => setProvider(id)}>
              <ProviderIcon provider={id} />
              <span>
                {PROVIDERS[id]}
                <span className="muted">{states[id]}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="provider-details">
          <h3>
            <ProviderIcon provider={provider} />
            {PROVIDERS[provider]}
          </h3>
          <div>
            <p>Status</p>
            <p className="muted">
              {account?.email ? (
                <>
                  Signed in as <Email email={account.email} hidden={streamer} />
                  {account.plan && ` · ${account.plan}`}
                </>
              ) : (
                states[provider]
              )}
            </p>
          </div>
          {account && (
            <div className="provider-row">
              <div>
                <p>Account</p>
                <p className="muted">Signing out applies to Claude Code everywhere on this PC.</p>
              </div>
              <button
                className="text-button"
                disabled={working || signingOut}
                title={working ? 'Stop the working threads first' : undefined}
                onClick={signOut}
              >
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          )}
        </div>
      </div>
      <header>
        <h2>Tools</h2>
      </header>
      <BlenderSetup open={blenderOpen} run={run} />
      <header>
        <h2>Appearance</h2>
      </header>
      <ThemePicker run={run} />
    </section>
  )
}

function describe(claude: ClaudeAccount | undefined): string {
  if (!claude) return 'Checking…'
  if (claude.status === 'missing') return 'Not installed'
  if (claude.status === 'signedOut') return 'Signed out'
  return claude.plan ? `Signed in · ${claude.plan}` : 'Signed in'
}

/** Blurs a stand-in rather than the email, because a blur can be undone. */
function Email({ email, hidden }: { email: string; hidden: boolean }) {
  if (!hidden) return <span className="email">{email}</span>
  return (
    <span role="img" aria-label="hidden email" title="Hidden by streamer mode">
      <span className="blurred" aria-hidden="true">
        someone@example.com
      </span>
    </span>
  )
}

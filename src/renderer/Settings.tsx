import { useState } from 'react'
import type { ClaudeAccount } from '../shared.ts'
import { ProviderIcon } from './icons.tsx'

interface Props {
  /** Undefined until Claude Code has been asked. */
  claude: ClaudeAccount | undefined
  /** Whether any thread is working. */
  working: boolean
  run: (change: () => Promise<unknown>) => Promise<boolean>
  onSignedOut: () => Promise<unknown>
}

export function Settings({ claude, working, run, onSignedOut }: Props) {
  const [signingOut, setSigningOut] = useState(false)

  async function signOut(): Promise<void> {
    setSigningOut(true)
    await run(async () => {
      await window.lemonade.signOut()
      await onSignedOut()
    })
    setSigningOut(false)
  }

  // The card that offers to install it or sign in is already showing.
  if (claude && claude.status !== 'ready') return null

  return (
    <section className="account" aria-label="Claude account">
      <ProviderIcon provider="claude" />
      <div>
        <p className="truncate">{claude?.email ?? 'Claude'}</p>
        <p className="muted">{claude ? (claude.plan ?? 'Signed in') : 'Checking…'}</p>
      </div>
      {claude && (
        <button
          className="text-button"
          disabled={working || signingOut}
          title={working ? 'Stop the working threads first' : 'Signs out Claude Code everywhere on this PC'}
          onClick={signOut}
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      )}
    </section>
  )
}

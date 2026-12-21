import { useState, type SubmitEvent } from 'react'
import type { ClaudeStatus } from '../shared.ts'

interface Props {
  status: Exclude<ClaudeStatus, 'ready'>
  run: (change: () => Promise<unknown>) => Promise<boolean>
  /** Looks at Claude Code again, and resolves to what it found. */
  check: () => Promise<ClaudeStatus>
}

/** Installs Claude Code and signs in to it. */
export function ClaudeSetup({ status, run, check }: Props) {
  const [step, setStep] = useState<'installing' | 'signingIn'>()
  const [code, setCode] = useState('')

  async function setUp(): Promise<void> {
    await run(async () => {
      try {
        if (status === 'missing') {
          setStep('installing')
          await window.lemonade.installClaude()
          // It may still be signed in from an earlier install.
          if ((await check()) === 'ready') return
        }
        setCode('')
        setStep('signingIn')
        await window.lemonade.signIn()
        await check()
      } finally {
        setStep(undefined)
      }
    })
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    await run(() => window.lemonade.sendSignInCode(code))
  }

  if (step === 'signingIn') {
    return (
      <form className="setup" onSubmit={submit}>
        <p>Finish signing in in your browser</p>
        <p className="muted">If it shows you a code, paste it here.</p>
        <input
          autoFocus
          aria-label="Sign-in code"
          placeholder="Code"
          autoComplete="off"
          spellCheck={false}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        <div className="form-actions">
          <button type="button" className="text-button" onClick={() => run(() => window.lemonade.openSignInPage())}>
            Browser didn't open?
          </button>
          <button type="button" className="text-button" onClick={() => run(() => window.lemonade.cancelSignIn())}>
            Cancel
          </button>
          <button className="primary" disabled={!code.trim()}>
            Use code
          </button>
        </div>
      </form>
    )
  }

  const missing = status === 'missing'
  return (
    <section className="setup" aria-label="Set up Claude">
      <p>{missing ? 'Claude Code needs to be installed' : 'Sign in to Claude'}</p>
      <p className="muted" role="status">
        {step === 'installing'
          ? 'Installing Claude Code. This can take a few minutes…'
          : missing
            ? "Lemonade uses it to work with Claude. It comes from Anthropic, and you'll sign in next."
            : 'This opens your browser. Claude Code keeps you signed in.'}
      </p>
      <div className="form-actions">
        <button className="primary" disabled={step !== undefined} onClick={setUp}>
          {missing ? 'Install and sign in' : 'Sign in'}
        </button>
      </div>
    </section>
  )
}

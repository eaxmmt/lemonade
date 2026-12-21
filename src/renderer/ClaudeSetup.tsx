import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import type { ClaudeStatus, SignInMethod } from '../shared.ts'

interface Props {
  status: Exclude<ClaudeStatus, 'ready'>
  run: (change: () => Promise<unknown>) => Promise<boolean>
  /** Looks at Claude Code again, and resolves to what it found. */
  check: () => Promise<ClaudeStatus>
}

const METHODS: Record<SignInMethod, string> = {
  claudeai: 'Claude plan',
  console: 'Anthropic Console (API billing)',
  sso: 'Single sign-on',
}

/** Installs Claude Code and signs in to it. */
export function ClaudeSetup({ status, run, check }: Props) {
  const [step, setStep] = useState<'installing' | 'browser' | 'terminal'>()
  const [method, setMethod] = useState<SignInMethod>('claudeai')
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  /** What would have to be cancelled now. */
  const active = useRef<'install' | 'signIn'>(null)
  const shown = useRef(false)

  // Nothing would show how to finish it.
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
      if (active.current === 'install') void window.lemonade.cancelInstall()
      if (active.current === 'signIn') void window.lemonade.cancelSignIn()
    }
  }, [])

  async function setUp(signInWith: 'browser' | 'terminal'): Promise<void> {
    await run(async () => {
      try {
        if (status === 'missing') {
          setStep('installing')
          active.current = 'install'
          await window.lemonade.installAgent('claude')
          active.current = null
          // It's still missing if this was cancelled, and may still be signed in from an earlier install.
          if ((await check()) !== 'signedOut') return
        }
        if (!shown.current) return
        setCode('')
        setCodeSent(false)
        setStep(signInWith)
        active.current = 'signIn'
        await window.lemonade.signIn(method, signInWith === 'terminal')
        active.current = null
        await check()
      } finally {
        active.current = null
        setStep(undefined)
      }
    })
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (await run(() => window.lemonade.sendSignInCode(code))) setCodeSent(true)
  }

  if (step === 'terminal') {
    return (
      <section className="setup" aria-label="Set up Claude">
        <p>Finish signing in in the terminal</p>
        <p className="muted" role="status">
          Claude Code opened in its own window. Lemonade carries on when it's done.
        </p>
        <div className="form-actions">
          <button className="text-button" onClick={() => run(() => window.lemonade.cancelSignIn())}>
            Cancel
          </button>
        </div>
      </section>
    )
  }

  if (step === 'browser') {
    return (
      <form className="setup" onSubmit={submit}>
        <p>Finish signing in in your browser</p>
        <p className="muted" role="status">
          {codeSent ? 'Checking your code…' : 'It ends by showing you a code. Paste it here.'}
        </p>
        <input
          autoFocus
          aria-label="Sign-in code"
          placeholder="Code"
          autoComplete="off"
          spellCheck={false}
          disabled={codeSent}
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
          <button className="primary" disabled={codeSent || !code.trim()}>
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
        {step === 'installing' && (
          <button className="text-button" onClick={() => run(() => window.lemonade.cancelInstall())}>
            Cancel
          </button>
        )}
        {!missing && (
          <>
            <select
              aria-label="Sign in with"
              value={method}
              onChange={(event) => setMethod(event.target.value as SignInMethod)}
            >
              {Object.entries(METHODS).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <button className="text-button" onClick={() => setUp('terminal')}>
              Use a terminal
            </button>
          </>
        )}
        <button className="primary" disabled={step !== undefined} onClick={() => setUp('browser')}>
          {missing ? 'Install and sign in' : 'Sign in'}
        </button>
      </div>
    </section>
  )
}

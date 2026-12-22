import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Agent, AgentStatus, AgentUpdate, BrowserAgent, ClaudeStatus } from '../shared.ts'
import { refreshAgents, type AgentData } from './agentData.ts'
import { ClaudeSetup } from './ClaudeSetup.tsx'
import { ProviderIcon } from './icons.tsx'
import { Limits } from './Limits.tsx'
import { Stats } from './Usage.tsx'
import { AGENT_IDS, AGENTS, showCost, showTokens, sum, total } from './usageData.ts'

type Run = (change: () => Promise<unknown>) => Promise<boolean>

interface Props {
  data: AgentData
  updates: AgentUpdate[]
  /** Whether emails are blurred. */
  streamer: boolean
  /** Whether any thread is working. */
  working: boolean
  run: Run
  checkClaude: () => Promise<ClaudeStatus>
}

/** Every agent on the left, with the picked one's account on the right. */
export function Providers(props: Props) {
  const { statuses, statusError } = props.data
  const [picked, setPicked] = useState<Agent>('codex')
  const status = statuses?.find(({ agent }) => agent === picked)
  const find = (agent: Agent) => statuses?.find((status) => status.agent === agent)

  return (
    <>
      {statusError && <p className="failure">The agents couldn't be checked. {statusError}</p>}
      <div className="providers">
        <div className="provider-list">
          {AGENT_IDS.map((agent) => (
            <button key={agent} aria-pressed={agent === picked} onClick={() => setPicked(agent)}>
              <ProviderIcon provider={agent} />
              <span>
                {AGENTS[agent].name}
                <Summary status={find(agent)} plan={props.data.details[agent]?.details?.plan} />
              </span>
            </button>
          ))}
        </div>
        <div className="provider-details">
          {status ? (
            <Details key={picked} status={status} {...props} />
          ) : (
            <div className="skeleton tall" role="status" aria-label="Checking agents" />
          )}
        </div>
      </div>
    </>
  )
}

function Summary({ status, plan }: { status: AgentStatus | undefined; plan: string | null | undefined }) {
  if (!status) return <span className="quiet">Checking…</span>
  const names = { missing: 'Not installed', signedOut: 'Signed out', signedIn: 'Signed in', unknown: 'Sign-in unknown' }
  const shownPlan = status.state === 'signedIn' ? (plan ?? status.plan) : null
  return (
    <span className="quiet">
      <i className={status.state} />
      <span className="truncate">{[names[status.state], shownPlan].filter(Boolean).join(' · ')}</span>
    </span>
  )
}

function Details({ status, data, ...props }: Props & { status: AgentStatus }) {
  const { agent, state, path, version } = status
  const update = props.updates.find((update) => update.agent === agent)
  const { report } = data
  const details = data.details[agent]
  const rows = report?.rows.filter((row) => row.agent === agent) ?? []
  const models = details?.details?.models ?? []

  return (
    <>
      <h2>
        <ProviderIcon provider={agent} /> {AGENTS[agent].name}
      </h2>
      <Account status={status} data={data} {...props} />
      {state !== 'missing' && (
        <Block title="Limits">
          <Limits agent={agent} state={details} />
        </Block>
      )}
      {report && (
        <Block
          title="Last 90 days"
          action={
            <button className="outline-button" onClick={() => props.run(window.lemonade.openUsage)}>
              See usage
            </button>
          }
        >
          <Stats
            stats={{
              Tokens: showTokens(sum(rows, (row) => total(row.tokens))),
              'API estimate': showCost(sum(rows, (row) => total(row.cost))),
              Sessions: String(report.sessions.filter((session) => session.agent === agent).length),
            }}
          />
        </Block>
      )}
      {models.length > 0 && (
        <Block title="Models on this account">
          <ul className="models">
            {models.map(({ id, name }) => (
              <li key={id}>{name}</li>
            ))}
          </ul>
        </Block>
      )}
      {path && (
        <Block title="Installation">
          {version && <p>Version {version}</p>}
          <p className="quiet small path">{path}</p>
          {update && <p className="quiet small">{update.updating ? `Installing version ${update.version}…` : `Version ${update.version} is out. Install it from the bottom of the sidebar.`}</p>}
          {update?.error && <p className="failure">The last update failed. {update.error}</p>}
        </Block>
      )}
    </>
  )
}

function Block({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <header>
        <h3>{title}</h3>
        {action}
      </header>
      {children}
    </section>
  )
}

type AccountProps = Props & { status: AgentStatus }

function Account({ status, data, streamer, working, run, checkClaude }: AccountProps) {
  const { agent, state } = status
  const { name } = AGENTS[agent]
  const [step, setStep] = useState<'confirming' | 'signingOut'>()

  // Claude Code has its own way in, with a code to paste.
  if (agent === 'claude' && (state === 'missing' || state === 'signedOut')) {
    const check = async () => {
      const found = await checkClaude()
      await refreshAgents(true)
      return found
    }
    return <ClaudeSetup status={state} run={run} check={check} />
  }
  if (agent !== 'claude' && state !== 'signedIn') return <SignIn agent={agent} state={state} run={run} />

  const known = data.details[agent]?.details
  const email = known?.account ?? status.account
  const plan = known?.plan ?? status.plan
  const inUse = working

  async function signOut(): Promise<void> {
    setStep('signingOut')
    await run(async () => {
      if (agent === 'claude') await window.lemonade.signOut()
      else await window.lemonade.signOutAgent(agent)
    })
    if (agent === 'claude') await run(checkClaude)
    await refreshAgents(true)
    setStep(undefined)
  }

  return (
    <Block
      title="Account"
      action={
        !step && (
          <button
            className="outline-button"
            disabled={inUse}
            title={inUse ? 'Stop the working threads first' : undefined}
            onClick={() => setStep('confirming')}
          >
            Sign out
          </button>
        )
      }
    >
      <p>
        {email && <Email email={email} hidden={streamer} />}
        {email && plan && ' · '}
        {plan ?? (!email && `${name} didn't say who is signed in.`)}
      </p>
      {step && (
        <div className="confirm">
          <p>Sign out of {name}?</p>
          <p className="quiet">
            This also signs you out in your terminal and other apps that use it. To switch accounts, sign out, then sign in again.
          </p>
          <button className="outline-button" disabled={step === 'signingOut' || inUse} onClick={signOut}>
            {step === 'signingOut' ? 'Signing out…' : 'Sign out'}
          </button>
          <button className="outline-button" disabled={step === 'signingOut'} onClick={() => setStep(undefined)}>
            Cancel
          </button>
        </div>
      )}
    </Block>
  )
}

/** Installs an agent if it's missing, and signs in to it in the browser. */
function SignIn({ agent, state, run }: { agent: BrowserAgent; state: AgentStatus['state']; run: Run }) {
  const { name } = AGENTS[agent]
  const [step, setStep] = useState<'installing' | 'signingIn'>()
  /** Whether this is still shown, and hasn't been cancelled. */
  const active = useRef(false)

  function cancel(): void {
    if (!active.current) return
    active.current = false
    void run(async () => {
      await window.lemonade.cancelInstall()
      await window.lemonade.cancelAgentSignIn(agent)
    })
  }
  // Nothing would show how to finish it.
  useEffect(() => cancel, [])

  async function setUp(): Promise<void> {
    active.current = true
    await run(async () => {
      if (state === 'missing') {
        setStep('installing')
        await window.lemonade.installAgent(agent)
      }
      if (!active.current) return
      setStep('signingIn')
      await window.lemonade.signInAgent(agent)
    })
    active.current = false
    await refreshAgents(true)
    setStep(undefined)
  }

  const missing = state === 'missing'
  return (
    <Block
      title={missing ? 'Set up' : 'Account'}
      action={
        <button className="outline-button" onClick={step ? cancel : setUp}>
          {step ? 'Cancel' : missing ? 'Install and sign in' : 'Sign in'}
        </button>
      }
    >
      <p role="status">
        {step === 'installing'
          ? `Installing ${name}. This can take a few minutes…`
          : step === 'signingIn'
            ? 'Continue in your browser.'
            : missing
              ? `Runs ${name}'s official installer, then opens sign-in.`
              : state === 'unknown'
                ? `${name} didn't say whether it's signed in.`
                : `Sign in with your browser to use ${name}.`}
      </p>
      {step === 'signingIn' && (
        <button className="text-button" onClick={() => run(() => window.lemonade.openAgentSignInPage(agent))}>
          Browser didn't open?
        </button>
      )}
    </Block>
  )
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

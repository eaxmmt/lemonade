import { useState } from 'react'
import type { Agent, Limit, ResetOutcome, SavedResets } from '../shared.ts'
import { refreshAgents, type DetailState } from './agentData.ts'
import { describeError } from './errors.ts'
import { Icon } from './icons.tsx'
import { AGENTS, showTime } from './usageData.ts'

const HOUR = 60 * 60_000

/** What's left of an agent's plan. */
export function Limits({ agent, state }: { agent: Agent; state: DetailState | undefined }) {
  if (!state) return <p className="quiet">Sign in to see limits.</p>
  if (state.error) return <p className="warning">Limits couldn't be read. {state.error}</p>
  if (!state.details) return <div className="skeleton" role="status" aria-label="Loading limits" />
  const { limits, resets } = state.details
  if (limits.length === 0) return <p className="quiet">This account has no limits to show.</p>
  return (
    <>
      <div className="limits">
        {limits.map((limit) => (
          <LimitCard key={limit.name} limit={limit} color={AGENTS[agent].color} />
        ))}
      </div>
      {resets && <Resets resets={resets} />}
    </>
  )
}

const OUTCOMES: Record<ResetOutcome, string> = {
  reset: 'Reset used. Your limits are full again.',
  nothingToReset: 'There was nothing to reset, so none was used.',
  noCredit: 'No resets are left.',
  alreadyRedeemed: 'That reset was already used.',
}

/** The resets saved up on the account, and a button that uses one. */
function Resets({ resets: { count, expiresAt } }: { resets: SavedResets }) {
  const [step, setStep] = useState<'confirming' | 'using'>()
  const [result, setResult] = useState<{ text: string; failed?: boolean }>()
  if (count === 0 && !step && !result) return null

  async function redeem(): Promise<void> {
    setStep('using')
    try {
      setResult({ text: OUTCOMES[await window.lemonade.redeemReset()] })
      await refreshAgents(true)
    } catch (cause) {
      setResult({ text: `The reset couldn't be used. ${describeError(cause)}`, failed: true })
    }
    setStep(undefined)
  }

  return (
    <div className="resets">
      {count > 0 && (
        <p>
          <span>
            {count === 1 ? '1 reset saved' : `${count} resets saved`}
            {expiresAt !== null && (
              <span className="quiet">
                {' · '}
                {count === 1 ? 'expires' : 'next expires'} in {showTime(expiresAt - Date.now())}
              </span>
            )}
          </span>
          {!step && (
            <button
              className="outline-button"
              onClick={() => {
                setResult(undefined)
                setStep('confirming')
              }}
            >
              Use reset
            </button>
          )}
        </p>
      )}
      {step && (
        <div className="confirm">
          <p>Use a saved reset?</p>
          <p className="quiet">This uses up one reset on your account and clears your current limits. It can't be undone.</p>
          <button className="outline-button" disabled={step === 'using'} onClick={redeem}>
            {step === 'using' ? 'Using…' : 'Use reset'}
          </button>
          <button className="outline-button" disabled={step === 'using'} onClick={() => setStep(undefined)}>
            Cancel
          </button>
        </div>
      )}
      {result && (
        <p className={result.failed ? 'failure' : undefined} role="status">
          {result.text}
        </p>
      )}
    </div>
  )
}

/** The line is where the limit would be if it were used evenly until the reset. */
function LimitCard({ limit: { name, percent, resetsAt, hours }, color }: { limit: Limit; color: string }) {
  const left = Math.min(100, Math.max(0, 100 - percent))
  const time = resetsAt === null ? null : resetsAt - Date.now()
  const even = time === null ? null : Math.min(100, Math.max(0, (time / (hours * HOUR)) * 100))
  const early = even !== null && left < even - 5
  return (
    <div className="limit">
      <p className="truncate" title={name}>
        {name}
      </p>
      <p className="quiet">
        <strong>{Math.round(left)}%</strong> left
      </p>
      <div className="meter" role="meter" aria-label={`${name} left`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(left)}>
        <div style={{ width: `${left}%`, background: color }} />
        {even !== null && <i style={{ left: `${even}%` }} title={`An even pace would leave ${Math.round(even)}%`} />}
      </div>
      <p className="quiet small">
        {time !== null && (
          <>
            <span className={early && left > 0 ? 'warning' : undefined}>{left <= 0 ? 'Used up' : early ? 'May run out early' : 'On track'}</span>
            <span>
              <Icon name="refresh" /> Resets in {showTime(time)}
            </span>
          </>
        )}
      </p>
    </div>
  )
}

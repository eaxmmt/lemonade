import { useEffect, useState } from 'react'
import type { Limit, Thread } from '../shared.ts'

const REFRESH = 5 * 60_000

interface Props {
  /** The one that's shown. */
  thread: Thread | undefined
  /** Changes when a thread starts or stops working. */
  working: string
}

/** How much of the Claude plan is used, and how much the shown thread used. */
export function Usage({ thread, working }: Props) {
  /** Undefined until it's known, and null if no plan limits apply. */
  const [limits, setLimits] = useState<Limit[] | null>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let closed = false
    async function load(): Promise<void> {
      try {
        const loaded = await window.lemonade.getLimits()
        if (closed) return
        setLimits(loaded)
        setFailed(false)
      } catch {
        if (!closed) setFailed(true)
      }
    }
    void load()
    const timer = setInterval(() => !document.hidden && void load(), REFRESH)
    return () => {
      closed = true
      clearInterval(timer)
    }
  }, [working])

  return (
    <section aria-label="Usage">
      <h2>Usage</h2>
      {limits?.map((limit) => <Meter key={limit.name} limit={limit} />)}
      {failed && <p className="muted">Claude Code didn't say how much of your plan is used.</p>}
      {limits === null && !failed && <p className="muted">No plan limits apply to this sign-in.</p>}
      {thread?.cost != null && (
        <p className="muted">
          This thread: {thread.context !== null && `context ${thread.context}% full, `}about ${thread.cost.toFixed(2)} at API
          prices
        </p>
      )}
    </section>
  )
}

function Meter({ limit: { name, percent, resetsAt } }: { limit: Limit }) {
  const level = percent >= 90 ? 'critical' : percent >= 75 ? 'warning' : ''
  return (
    <div className="limit">
      <span>{name}</span>
      <span>{Math.round(percent)}%</span>
      <div className="meter" role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className={level} style={{ width: `${Math.min(percent, 100)}%` }} />
      </div>
      {resetsAt !== null && <span className="muted">Resets {resetTime(resetsAt)}</span>}
    </div>
  )
}

/** The time if it's within a day, and the weekday too if it isn't. */
function resetTime(at: number): string {
  const soon = at - Date.now() < 24 * 60 * 60_000
  return new Date(at).toLocaleString([], { ...(!soon && { weekday: 'short' }), hour: 'numeric', minute: '2-digit' })
}

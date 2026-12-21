import { useEffect, useState } from 'react'
import { TOKEN_KINDS, type ByKind, type History, type Limit, type Thread } from '../shared.ts'
import { HourChart } from './HourChart.tsx'
import { Icon, ProviderIcon } from './icons.tsx'

const REFRESH = 5 * 60_000
const HOUR = 60 * 60_000

interface Loaded {
  /** Null if no plan limits apply, and undefined if Claude Code didn't say. */
  limits?: Limit[] | null
  history?: History
}

/** Kept while another tab is open, so coming back doesn't start empty. */
let last: Loaded | undefined

interface Props {
  /** The one that's shown. */
  thread: Thread | undefined
  /** Changes when a thread starts or stops working. */
  working: string
}

export function Usage({ thread, working }: Props) {
  const [loaded, setLoaded] = useState(last)

  useEffect(() => {
    let closed = false
    async function load(): Promise<void> {
      const [limits, history] = await Promise.allSettled([window.lemonade.getLimits(), window.lemonade.getHistory()])
      last = {
        ...(limits.status === 'fulfilled' && { limits: limits.value }),
        ...(history.status === 'fulfilled' && { history: history.value }),
      }
      if (!closed) setLoaded(last)
    }
    void load()
    const timer = setInterval(() => !document.hidden && void load(), REFRESH)
    return () => {
      closed = true
      clearInterval(timer)
    }
  }, [working])

  return (
    <div className="usage">
      {loaded ? (
        <>
          <Limits limits={loaded.limits} thread={thread} />
          {loaded.history ? <LastDay history={loaded.history} /> : <p className="muted">Claude Code's logs couldn't be read.</p>}
        </>
      ) : (
        <p className="muted">Loading…</p>
      )}
    </div>
  )
}

function Limits({ limits, thread }: { limits: Limit[] | null | undefined; thread: Thread | undefined }) {
  return (
    <>
      <h3>
        <ProviderIcon provider="claude" /> Claude
      </h3>
      {limits === undefined && <p className="muted">Claude Code didn't say how much of your plan is used.</p>}
      {limits === null && <p className="muted">No plan limits apply to this sign-in.</p>}
      {limits?.map((limit) => <LimitCard key={limit.name} limit={limit} />)}
      {thread?.cost != null && (
        <p className="muted">
          This thread: {thread.context !== null && `context ${thread.context}% full, `}
          {dollars(thread.cost)} at API prices
        </p>
      )}
    </>
  )
}

/** What's left of a limit, with a line where it would be if it were used evenly until the reset. */
function LimitCard({ limit: { name, percent, resetsAt, hours } }: { limit: Limit }) {
  const left = Math.max(0, 100 - percent)
  const time = resetsAt === null ? null : Math.max(0, resetsAt - Date.now())
  const even = time === null ? null : Math.min(100, (time / (hours * HOUR)) * 100)
  const fast = even !== null && left < even
  const pace = fast ? 'Being used faster than it refills' : 'Lasts until the reset at this pace'
  return (
    <div className="limit">
      <div>
        <p>{name}</p>
        <p className="left">
          <strong>{Math.round(left)}%</strong> left
          {even !== null && (
            <span role="img" aria-label={pace} title={pace}>
              <Icon name={fast ? 'up' : 'down'} />
            </span>
          )}
        </p>
      </div>
      <div className="meter" role="meter" aria-label={`${name} left`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={left}>
        <div style={{ width: `${left}%` }} />
        {even !== null && <i style={{ left: `${even}%` }} />}
        {time !== null && resetsAt !== null && (
          <span title={`Resets ${new Date(resetsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`}>
            <Icon name="reset" /> {duration(time)}
          </span>
        )}
      </div>
    </div>
  )
}

const KIND_NAMES: ByKind extends Record<infer Kind, number> ? Record<Kind, string> : never = {
  input: 'Input',
  cacheRead: 'Cache read',
  cacheWrite: 'Cache write',
  thinking: 'Thinking',
  output: 'Other output',
}

const sum = (amounts: ByKind | null) => (amounts ? TOKEN_KINDS.reduce((total, kind) => total + amounts[kind], 0) : 0)

function LastDay({ history: { sessions, models, hours, saved } }: { history: History }) {
  const tokens = models.reduce((total, model) => total + sum(model.tokens), 0)
  const cost = models.reduce((total, model) => total + sum(model.cost), 0)
  const kinds = TOKEN_KINDS.map((kind) => ({
    kind,
    amount: models.reduce((total, model) => total + model.tokens[kind], 0),
  })).filter(({ amount }) => amount > 0)

  return (
    <>
      <h3>
        Last 24 hours
        <span className="muted">
          {sessions} {sessions === 1 ? 'session' : 'sessions'} on this PC
        </span>
      </h3>
      <dl>
        <Stat name="Tokens" value={count(tokens)} />
        <Stat name="Cost at API prices" value={dollars(cost)} />
        <Stat name="Saved by caching" value={dollars(saved)} />
      </dl>
      {tokens > 0 && (
        <>
          <HourChart hours={hours} show={count} showCost={dollars} />
          <div className="kinds" aria-hidden="true">
            {kinds.map(({ kind, amount }) => (
              <i key={kind} className={kind} style={{ flexGrow: amount / tokens }} />
            ))}
          </div>
          <ul className="legend">
            {kinds.map(({ kind, amount }) => (
              <li key={kind}>
                <i className={kind} /> {KIND_NAMES[kind]} <span>{count(amount)}</span>
              </li>
            ))}
          </ul>
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Tokens</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              {models
                .toSorted((a, b) => sum(b.tokens) - sum(a.tokens))
                .map((model) => (
                  <tr key={model.model}>
                    <td className="truncate" title={model.model}>
                      {model.model.replace('claude-', '')}
                    </td>
                    <td>{count(sum(model.tokens))}</td>
                    <td>{model.cost ? dollars(sum(model.cost)) : '?'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </>
      )}
      {models.some((model) => model.cost === null) && (
        <p className="muted">Lemonade doesn't know the price of models marked "?", so the cost leaves them out.</p>
      )}
    </>
  )
}

function Stat({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  )
}

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 })
const count = (tokens: number) => compact.format(tokens)

function dollars(amount: number): string {
  return amount > 0 && amount < 0.01 ? '<$0.01' : `$${amount.toFixed(2)}`
}

/** Such as "6d 18h", "1h 35m" or "4m". */
function duration(time: number): string {
  const minutes = Math.ceil(time / 60_000)
  const hours = Math.floor(minutes / 60)
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

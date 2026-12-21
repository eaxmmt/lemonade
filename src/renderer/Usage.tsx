import { useEffect, useState } from 'react'
import { TOKEN_KINDS, type ByKind, type History, type Limit, type Thread } from '../shared.ts'
import { HourChart } from './HourChart.tsx'
import { Icon, ProviderIcon } from './icons.tsx'
import { Tabs } from './Tabs.tsx'

const REFRESH = 5 * 60_000
const HOUR = 60 * 60_000
const VIEWS = { limits: 'Limits', tokens: 'Tokens', cost: 'Cost' }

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
  const [view, setView] = useState<keyof typeof VIEWS>('limits')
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
      <Tabs className="segments" label="Usage" tabs={VIEWS} current={view} onChange={setView} />
      {!loaded ? (
        <p className="muted">Loading…</p>
      ) : view === 'limits' ? (
        <Limits limits={loaded.limits} thread={thread} />
      ) : loaded.history ? (
        <Totals history={loaded.history} by={view} />
      ) : (
        <p className="muted">Claude Code's logs couldn't be read.</p>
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

/** The last 24 hours, by tokens or by cost. */
function Totals({ history: { sessions, models, hours, saved }, by }: { history: History; by: 'tokens' | 'cost' }) {
  const [breakdown, setBreakdown] = useState<'model' | 'hour'>('model')
  const show = by === 'tokens' ? count : dollars
  const total = (kind: (typeof TOKEN_KINDS)[number], of: 'tokens' | 'cost' = by) =>
    models.reduce((sum, model) => sum + (model[of]?.[kind] ?? 0), 0)
  const tokens = models.reduce((total, model) => total + sum(model.tokens), 0)
  const cost = models.reduce((total, model) => total + sum(model.cost), 0)
  const all = by === 'tokens' ? tokens : cost
  const kinds = TOKEN_KINDS.map((kind) => ({ kind, amount: total(kind) })).filter(({ amount }) => amount > 0)
  const rows =
    breakdown === 'model'
      ? models
          .map((model) => ({ key: model.model, name: model.model, tokens: sum(model.tokens), cost: model.cost && sum(model.cost) }))
          .sort((a, b) => (b[by] ?? 0) - (a[by] ?? 0))
      : hours
          .filter((hour) => hour.tokens > 0)
          .map((hour) => ({ key: String(hour.start), name: clock(hour.start), tokens: hour.tokens, cost: hour.cost }))
          .reverse()
  const most = Math.max(...rows.map((row) => row[by] ?? 0))

  return (
    <>
      <p className="headline">{show(all)}</p>
      <p className="muted">Last 24 hours on this PC{by === 'cost' && ' · API estimate'}</p>
      <div className="provider-row">
        <ProviderIcon provider="claude" /> Claude Code
        <span className="muted">
          {sessions} {sessions === 1 ? 'session' : 'sessions'}
        </span>
        <span>{by === 'tokens' ? dollars(cost) : `${count(tokens)} tokens`}</span>
      </div>
      <HourChart title={by === 'tokens' ? 'Hourly tokens' : 'Hourly cost'} hours={hours} by={by} show={show} />

      <h3>Totals</h3>
      <dl>
        <Stat name="Processed tokens" value={count(tokens)} />
        <Stat name="Cached input" value={count(total('cacheRead', 'tokens'))} />
        <Stat name="Uncached input" value={count(total('input', 'tokens') + total('cacheWrite', 'tokens'))} />
        <Stat name="Output" value={count(total('thinking', 'tokens') + total('output', 'tokens'))} />
        <Stat name="Cache savings" value={dollars(saved)} />
      </dl>

      {kinds.length > 0 && (
        <>
          <h3>{by === 'tokens' ? 'Tokens' : 'Cost'} by type</h3>
          <div className="kinds" aria-hidden="true">
            {kinds.map(({ kind, amount }) => (
              <i key={kind} className={kind} style={{ flexGrow: amount / all }} />
            ))}
          </div>
          <ul className="legend">
            {kinds.map(({ kind, amount }) => (
              <li key={kind}>
                <i className={kind} /> {KIND_NAMES[kind]} <span>{show(amount)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="breakdown">
        <h3>Breakdown</h3>
        <Tabs className="segments" label="Breakdown" tabs={{ model: 'Model', hour: 'Hour' }} current={breakdown} onChange={setBreakdown} />
      </div>
      <table>
        <thead>
          <tr>
            <th>{breakdown === 'model' ? 'Model' : 'Hour'}</th>
            <th>Cost</th>
            <th>Share</th>
            <th>Tokens</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <td title={row.name}>
                <span>{row.name.replace('claude-', '')}</span>
                <i style={{ width: `${((row[by] ?? 0) / most) * 100}%` }} />
              </td>
              <td>{row.cost === null ? '?' : dollars(row.cost)}</td>
              <td>{all > 0 ? (((row[by] ?? 0) / all) * 100).toFixed(1) : 0}%</td>
              <td>{count(row.tokens)}</td>
            </tr>
          ))}
        </tbody>
      </table>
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

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric' })

/** Such as "6d 18h", "1h 35m" or "4m". */
function duration(time: number): string {
  const minutes = Math.ceil(time / 60_000)
  const hours = Math.floor(minutes / 60)
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

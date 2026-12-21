import type { Agent, Limit } from '../shared.ts'
import type { DetailState } from './agentData.ts'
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
      {resets > 0 && (
        <p className="quiet small">{resets === 1 ? '1 free limit reset available' : `${resets} free limit resets available`}</p>
      )}
    </>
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

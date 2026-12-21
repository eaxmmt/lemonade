import { useState } from 'react'
import type { Agent, UsageReport, UsageRow } from '../shared.ts'
import type { AgentData } from './agentData.ts'
import { ProviderIcon } from './icons.tsx'
import { Limits } from './Limits.tsx'
import { Segmented } from './Segmented.tsx'
import {
  AGENT_IDS,
  AGENTS,
  amount,
  DAYS,
  inRange,
  KINDS,
  show,
  showCost,
  showDay,
  showShare,
  showTokens,
  sum,
  total,
  type Metric,
  type Range,
} from './usageData.ts'
import { UsageChart } from './UsageChart.tsx'

/** What's left of each plan, and everything the agents did on this PC. */
export function Usage({ data: { statuses, details, statusError, report, reportError, days } }: { data: AgentData }) {
  const agents = statuses ? statuses.filter(({ state }) => state !== 'missing').map(({ agent }) => agent) : statusError ? [] : AGENT_IDS
  return (
    <div className="usage">
      <section aria-labelledby="limits-title">
        <div>
          <h2 id="limits-title">Limits</h2>
          <p className="quiet">What's left of each plan. The line marks where an even pace would leave you.</p>
        </div>
        {statusError && <p className="failure">The agents couldn't be checked. {statusError}</p>}
        {statuses && agents.length === 0 && <p className="quiet">No agents found on this PC.</p>}
        {agents.map((agent) => (
          <div key={agent} className="agent-limits">
            <h3>
              <ProviderIcon provider={agent} /> {AGENTS[agent].name}
            </h3>
            <Limits agent={agent} state={statuses ? details[agent] : {}} />
          </div>
        ))}
      </section>
      <section aria-labelledby="history-title">
        <div>
          <h2 id="history-title">History</h2>
          <p className="quiet">
            Everything these agents did on this PC, in Lemonade and elsewhere. Cost is what it would be at API prices, not what your plan
            charges.
          </p>
        </div>
        {reportError ? (
          <p className="failure" role="alert">
            Usage couldn't be read. {reportError}
          </p>
        ) : !report ? (
          <div className="skeleton tall" role="status" aria-label="Reading usage" />
        ) : report.rows.length === 0 ? (
          <p className="quiet">No usage in the last {DAYS} days.</p>
        ) : (
          <History report={report} days={days} />
        )}
      </section>
    </div>
  )
}

function History({ report, days }: { report: UsageReport; days: Date[] }) {
  const [metric, setMetric] = useState<Metric>('tokens')
  const [range, setRange] = useState<Range>(30)
  const [group, setGroup] = useState<'model' | 'day'>('model')
  const { rows, sessions } = inRange(report, range)
  const first = DAYS - range
  const all = sum(rows, (row) => amount(row, metric))
  const other = metric === 'cost' ? 'tokens' : 'cost'
  const agents = AGENT_IDS.filter((agent) => report.rows.some((row) => row.agent === agent))
  const stats = {
    Tokens: showTokens(sum(rows, (row) => total(row.tokens))),
    'Cached input': showTokens(sum(rows, (row) => row.tokens.cacheRead)),
    'New input': showTokens(sum(rows, (row) => row.tokens.input + row.tokens.cacheWrite)),
    Output: showTokens(sum(rows, (row) => row.tokens.output)),
    'Saved by caching': showCost(sum(rows, (row) => row.saved)),
  }
  const series = agents.map((agent) => {
    const values = Array<number>(range).fill(0)
    for (const row of rows) if (row.agent === agent) values[row.day - first]! += amount(row, metric)
    return { agent, values }
  })

  return (
    <>
      <div className="choices">
        <Segmented
          label="Range"
          value={range}
          onChange={setRange}
          options={[
            [7, '7 days'],
            [30, '30 days'],
            [90, '90 days'],
          ]}
        />
        <Segmented
          label="Measure"
          value={metric}
          onChange={setMetric}
          options={[
            ['tokens', 'Tokens'],
            ['cost', 'Cost'],
          ]}
        />
      </div>
      <div className="overview">
        <div>
          <p className="total">{show(all, metric)}</p>
          <p className="quiet">
            {sessions.length.toLocaleString()} sessions{metric === 'cost' && ' · API estimate'}
          </p>
          <ul className="agent-totals">
            {agents.map((agent) => {
              const own = rows.filter((row) => row.agent === agent)
              const value = sum(own, (row) => amount(row, metric))
              return (
                <li key={agent}>
                  <p>
                    <i className="dash" style={{ background: AGENTS[agent].color }} />
                    <ProviderIcon provider={agent} />
                    <span>{AGENTS[agent].name}</span>
                    <span>{show(value, metric)}</span>
                  </p>
                  <p className="quiet small">
                    {showShare(value, all)} · {show(sum(own, (row) => amount(row, other)), other)} ·{' '}
                    {sessions.filter((session) => session.agent === agent).length} sessions
                  </p>
                </li>
              )
            })}
          </ul>
        </div>
        <div>
          <h3>Daily {metric}</h3>
          <UsageChart days={days.slice(first)} series={series} metric={metric} />
        </div>
      </div>
      <Stats stats={stats} />
      <ByKind rows={rows} metric={metric} />
      <div>
        <div className="breakdown-title">
          <h3>Breakdown</h3>
          <Segmented
            label="Group by"
            value={group}
            onChange={setGroup}
            options={[
              ['model', 'Model'],
              ['day', 'Day'],
            ]}
          />
        </div>
        <Breakdown rows={rows} metric={metric} group={group} days={days} />
      </div>
    </>
  )
}

export function Stats({ stats }: { stats: Record<string, string> }) {
  return (
    <dl className="stats">
      {Object.entries(stats).map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function ByKind({ rows, metric }: { rows: UsageRow[]; metric: Metric }) {
  const kinds = KINDS.map((kind) => ({ ...kind, value: sum(rows, (row) => row[metric][kind.id]) }))
  const all = sum(kinds, ({ value }) => value)
  return (
    <div>
      <h3>{metric === 'cost' ? 'Cost' : 'Tokens'} by type</h3>
      <div className="kinds" aria-hidden="true">
        {kinds.map(({ id, name, color, value }) => (
          <i key={id} title={`${name}: ${show(value, metric)}`} style={{ flexGrow: value / (all || 1), background: color }} />
        ))}
      </div>
      <ul className="legend">
        {kinds.map(({ id, name, color, value }) => (
          <li key={id}>
            <i style={{ background: color }} />
            <span className="quiet">{name}</span>
            <strong>{show(value, metric)}</strong>
            <span className="quiet">{showShare(value, all)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

interface Line {
  key: string
  name: string
  /** Undefined for a day, which can have more than one. */
  agent?: Agent
  tokens: number
  cost: number
  priced: boolean
}

function Breakdown({ rows, metric, group, days }: { rows: UsageRow[]; metric: Metric; group: 'model' | 'day'; days: Date[] }) {
  const byDay = group === 'day'
  const lines = new Map<string, Line>()
  for (const row of rows) {
    const key = byDay ? String(row.day) : `${row.agent}/${row.model}`
    let line = lines.get(key)
    if (!line) {
      line = { key, name: byDay ? showDay(days[row.day]!) : row.model, tokens: 0, cost: 0, priced: false, ...(!byDay && { agent: row.agent }) }
      lines.set(key, line)
    }
    line.tokens += total(row.tokens)
    line.cost += total(row.cost)
    line.priced ||= row.priced
  }
  const sorted = [...lines.values()].sort((a, b) => (byDay ? Number(b.key) - Number(a.key) : b[metric] - a[metric]))
  const all = sum(sorted, (line) => line[metric])
  const most = Math.max(...sorted.map((line) => line[metric]))

  return (
    <table>
      <thead>
        <tr>
          <th>{byDay ? 'Day' : 'Model'}</th>
          <th>Cost</th>
          <th>Share</th>
          <th>Tokens</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((line) => (
          <tr key={line.key}>
            <td>
              <span title={line.name}>
                {line.agent && <ProviderIcon provider={line.agent} />}
                <span className="truncate">{line.name}</span>
              </span>
              <i style={{ width: `${(line[metric] / (most || 1)) * 60}%`, ...(line.agent && { background: AGENTS[line.agent].color }) }} />
            </td>
            <td>{line.priced ? showCost(line.cost) : <span className="quiet">No price</span>}</td>
            <td>{showShare(line[metric], all)}</td>
            <td>{showTokens(line.tokens)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

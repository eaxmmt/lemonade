import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Agent } from '../shared.ts'
import { AGENTS, scale, show, showDay, type Metric } from './usageData.ts'

interface Props {
  days: Date[]
  /** Each agent's amount for every day. */
  series: { agent: Agent; values: number[] }[]
  metric: Metric
}

/** A line for each agent. Pointing at a day, or using the arrow keys, shows its amounts. */
export function UsageChart({ days, series, metric }: Props) {
  const [pointed, setPointed] = useState<number>()
  const last = days.length - 1
  const { top, ticks } = scale(Math.max(...series.flatMap(({ values }) => values)))
  const x = (index: number) => (index / last) * 100
  const y = (value: number) => 100 - (value / top) * 100
  const clamp = (index: number) => Math.min(last, Math.max(0, index))

  function point(event: PointerEvent<HTMLDivElement>): void {
    const box = event.currentTarget.getBoundingClientRect()
    setPointed(clamp(Math.round(((event.clientX - box.left) / box.width) * last)))
  }

  function onKeyDown(event: KeyboardEvent): void {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    event.preventDefault()
    setPointed(clamp((pointed ?? last) + step))
  }

  return (
    <div
      className="chart"
      role="img"
      aria-label={`Daily ${metric} by agent. Use the left and right arrow keys to read each day.`}
      tabIndex={0}
      onPointerMove={point}
      onPointerLeave={() => setPointed(undefined)}
      onFocus={(event) => event.currentTarget.matches(':focus-visible') && setPointed(last)}
      onBlur={() => setPointed(undefined)}
      onKeyDown={onKeyDown}
    >
      {ticks.map((tick) => (
        <div key={tick} className="tick" style={{ top: `${y(tick)}%` }}>
          <span>{metric === 'cost' ? `$${tick.toLocaleString('en-US')}` : show(tick, metric)}</span>
        </div>
      ))}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        {series.map(({ agent, values }) => {
          const line = values.map((value, index) => `${x(index)},${y(value)}`).join(' ')
          return (
            <g key={agent} fill={AGENTS[agent].color} stroke={AGENTS[agent].color}>
              <polygon points={`0,100 ${line} 100,100`} />
              <polyline points={line} />
            </g>
          )
        })}
      </svg>
      {[0, Math.round(last / 2), last].map((index, position) => (
        <span key={index} className="day" style={{ left: `${x(index)}%`, translate: `${position * -50}%` }}>
          {showDay(days[index]!)}
        </span>
      ))}
      {pointed !== undefined && pointed <= last && (
        <>
          <i className="pointer" style={{ left: `${x(pointed)}%` }} />
          {series.map(({ agent, values }) => (
            <i
              key={agent}
              className="point"
              style={{ left: `${x(pointed)}%`, top: `${y(values[pointed]!)}%`, background: AGENTS[agent].color }}
            />
          ))}
          <div
            className="tooltip"
            role="status"
            style={pointed > last / 2 ? { right: `calc(${100 - x(pointed)}% + 12px)` } : { left: `calc(${x(pointed)}% + 12px)` }}
          >
            <p className="quiet small">{showDay(days[pointed]!)}</p>
            {series.map(({ agent, values }) => (
              <p key={agent}>
                <i className="dash" style={{ background: AGENTS[agent].color }} />
                <strong>{show(values[pointed]!, metric)}</strong>
                <span className="quiet">{AGENTS[agent].name}</span>
              </p>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

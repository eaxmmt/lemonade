import { useState } from 'react'
import type { History } from '../shared.ts'

const WIDTH = 312
const HEIGHT = 112
const LEFT = 34
const TOP = 6
const BOTTOM = 94

interface Props {
  hours: History['hours']
  show: (tokens: number) => string
  showCost: (cost: number) => string
}

/** Tokens over the last 24 hours. Pointing at an hour shows its tokens and cost. */
export function HourChart({ hours, show, showCost }: Props) {
  const [pointed, setPointed] = useState<number>()
  const step = roundStep(Math.max(...hours.map((hour) => hour.tokens)) / 3)
  const x = (index: number) => LEFT + (index / (hours.length - 1)) * (WIDTH - LEFT - 2)
  const y = (amount: number) => BOTTOM - (amount / (step * 3)) * (BOTTOM - TOP)
  // Leveling off at every hour keeps the curve from dipping below zero.
  const line = hours
    .map((hour, index) => {
      if (index === 0) return `M${x(0)},${y(hour.tokens)}`
      const middle = (x(index - 1) + x(index)) / 2
      return `C${middle},${y(hours[index - 1]!.tokens)} ${middle},${y(hour.tokens)} ${x(index)},${y(hour.tokens)}`
    })
    .join('')
  const time = (index: number) => new Date(hours[index]!.start).toLocaleTimeString([], { hour: 'numeric' })
  const hour = pointed === undefined ? undefined : hours[pointed]

  function point(event: React.PointerEvent<SVGSVGElement>): void {
    const box = event.currentTarget.getBoundingClientRect()
    const at = (((event.clientX - box.left) / box.width) * WIDTH - LEFT) / (WIDTH - LEFT - 2)
    setPointed(Math.min(hours.length - 1, Math.max(0, Math.round(at * (hours.length - 1)))))
  }

  return (
    <figure>
      <figcaption>
        Tokens by hour
        {hour && (
          <span>
            {time(pointed!)} · {show(hour.tokens)} · {showCost(hour.cost)}
          </span>
        )}
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Tokens by hour" onPointerMove={point} onPointerLeave={() => setPointed(undefined)}>
        {[0, 1, 2, 3].map((tick) => (
          <g key={tick}>
            <path className="grid" d={`M${LEFT},${y(tick * step)}H${WIDTH}`} />
            <text x={LEFT - 5} y={y(tick * step) + 3} textAnchor="end">
              {show(tick * step)}
            </text>
          </g>
        ))}
        <path className="area" d={`${line}V${BOTTOM}H${LEFT}Z`} />
        <path className="line" d={line} />
        <text x={LEFT} y={HEIGHT - 4}>{time(0)}</text>
        <text x={x(12)} y={HEIGHT - 4} textAnchor="middle">{time(12)}</text>
        <text x={WIDTH} y={HEIGHT - 4} textAnchor="end">{time(hours.length - 1)}</text>
        {hour && (
          <>
            <path className="pointer" d={`M${x(pointed!)},${TOP}V${BOTTOM}`} />
            <circle cx={x(pointed!)} cy={y(hour.tokens)} r="3.5" />
          </>
        )}
      </svg>
    </figure>
  )
}

/** The next 1, 2, 2.5 or 5 times a power of ten. */
function roundStep(least: number): number {
  if (least <= 0) return 1
  const power = 10 ** Math.floor(Math.log10(least))
  return power * [1, 2, 2.5, 5, 10].find((step) => step * power >= least)!
}

import type { Agent, TokenSplit, UsageReport, UsageRow } from '../shared.ts'

export type Metric = 'tokens' | 'cost'
export type Range = 7 | 30 | 90

/** How many days a report has. */
export const DAYS = 90

/** In the order they're shown. */
export const AGENTS: Record<Agent, { name: string; color: string }> = {
  codex: { name: 'Codex', color: '#0fb5a0' },
  claude: { name: 'Claude Code', color: '#d97757' },
  antigravity: { name: 'Antigravity', color: '#8b7cf6' },
}
export const AGENT_IDS = Object.keys(AGENTS) as Agent[]

/** Each color is its light version, then its dark one. */
export const KINDS: { id: keyof TokenSplit; name: string; color: string }[] = [
  { id: 'input', name: 'Input', color: 'light-dark(#777a83, #737373)' },
  { id: 'cacheRead', name: 'Cache read', color: 'light-dark(#c3c5cc, #404040)' },
  { id: 'cacheWrite', name: 'Cache write', color: 'light-dark(#54575f, #a3a3a3)' },
  { id: 'output', name: 'Output', color: 'light-dark(#18191c, #f5f5f5)' },
]

/** When each day started, oldest first. */
export function lastDays(now = new Date()): Date[] {
  return Array.from({ length: DAYS }, (_, index) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - (DAYS - 1 - index)))
}

export const total = (split: TokenSplit) => split.input + split.cacheRead + split.cacheWrite + split.output
export const sum = <T>(items: readonly T[], value: (item: T) => number) => items.reduce((all, item) => all + value(item), 0)
export const amount = (row: UsageRow, metric: Metric) => total(row[metric])

export function inRange({ rows, sessions }: UsageReport, range: Range): UsageReport {
  const first = DAYS - range
  return { rows: rows.filter(({ day }) => day >= first), sessions: sessions.filter(({ day }) => day >= first) }
}

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 })
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export const showTokens = (tokens: number) => compact.format(tokens)
export const showCost = (cost: number) => dollars.format(cost)
export const show = (value: number, metric: Metric) => (metric === 'cost' ? showCost(value) : showTokens(value))
export const showDay = (day: Date) => day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export function showShare(part: number, whole: number): string {
  const share = whole ? (part / whole) * 100 : 0
  return share > 0 && share < 0.1 ? '<0.1%' : `${share.toFixed(1)}%`
}

/** Such as "6d 18h", "1h 35m" or "4m". */
export function showTime(time: number): string {
  const minutes = Math.max(0, Math.round(time / 60_000))
  const hours = Math.floor(minutes / 60)
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

/** The top of a chart and where its lines go: every 1, 2, 2.5 or 5 times a power of ten. */
export function scale(most: number): { top: number; ticks: number[] } {
  if (most <= 0) return { top: 1, ticks: [0] }
  const least = most / 3
  const power = 10 ** Math.floor(Math.log10(least))
  const step = power * ([1, 2, 2.5, 5].find((step) => step * power >= least) ?? 10)
  const count = Math.ceil(most / step)
  return { top: count * step, ticks: Array.from({ length: count + 1 }, (_, index) => index * step) }
}

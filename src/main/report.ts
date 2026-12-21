import type { Agent, UsageReport, UsageRow } from '../shared.ts'
import { findLogs, readLog, type Request } from './logs.ts'
import { price } from './prices.ts'

const add = <T extends Record<string, number>>(total: T, more: T) => {
  for (const key in total) (total as Record<string, number>)[key]! += more[key]!
}

/** Adds everything up by day, agent and model. Days are when each one started, oldest first. */
export function summarize(requests: Iterable<Request & { agent: Agent }>, days: number[]): UsageReport {
  // A request is logged once for each part of its reply, and again in sessions that branch off.
  const unique = new Map<string, Request & { agent: Agent }>()
  for (const request of requests) {
    const key = `${request.agent}/${request.key}`
    const known = unique.get(key)
    if (!known) {
      unique.set(key, { ...request, tokens: { ...request.tokens } })
      continue
    }
    for (const kind of Object.keys(known.tokens) as (keyof typeof known.tokens)[]) {
      known.tokens[kind] = Math.max(known.tokens[kind], request.tokens[kind])
    }
    known.hourLong = Math.max(known.hourLong, request.hourLong)
    known.at = Math.min(known.at, request.at)
  }

  const rows = new Map<string, UsageRow>()
  const sessions = new Map<string, UsageReport['sessions'][number]>()
  for (const request of unique.values()) {
    const { agent, model, tokens } = request
    const day = days.findLastIndex((start) => start <= request.at)
    if (day === -1) continue
    const session = sessions.get(`${agent}/${request.session}`)
    sessions.set(`${agent}/${request.session}`, { agent, day: Math.max(day, session?.day ?? 0) })

    const priced = price(request)
    const key = `${day}/${agent}/${model}`
    let row = rows.get(key)
    if (!row) {
      const none = () => ({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 })
      row = { day, agent, model, tokens: none(), cost: none(), saved: 0, priced: priced !== null }
      rows.set(key, row)
    }
    add(row.tokens, tokens)
    if (!priced) continue
    add(row.cost, priced.cost)
    row.saved += priced.saved
  }
  return { rows: [...rows.values()], sessions: [...sessions.values()] }
}

export function createReport(days: number[]): UsageReport {
  function* requests() {
    for (const log of findLogs(days[0]!)) {
      try {
        for (const request of readLog(log)) yield { ...request, agent: log.agent }
      } catch {
        // Agents delete old logs, and may have one locked.
      }
    }
  }
  return summarize(requests(), days)
}

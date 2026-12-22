import { useEffect, useSyncExternalStore } from 'react'
import type { Agent, AgentDetails, AgentStatus, UsageReport } from '../shared.ts'
import { describeError } from './errors.ts'
import { saveModels } from './models.ts'
import { loadSaved, saveAgents, saveReport } from './savedData.ts'
import { lastDays } from './usageData.ts'

const REFRESH = 5 * 60_000

/** What an agent said about its plan, or why it didn't. Empty until it has answered. */
export interface DetailState {
  details?: AgentDetails
  error?: string
}

export interface AgentData {
  /** Undefined until they've been checked. */
  statuses?: AgentStatus[]
  /** Only for agents that are signed in. */
  details: Partial<Record<Agent, DetailState>>
  report?: UsageReport
  /** The days in the report. */
  days: Date[]
  statusError?: string
  reportError?: string
  checking: boolean
}

/** Starts with what was found last, even by a window that has closed, so only the first time starts empty. */
let data: AgentData = { details: {}, days: lastDays(), checking: false, ...loadSaved() }
const listeners = new Set<() => void>()
let pending: Promise<void> | undefined

function change(changes: Partial<AgentData>): void {
  data = { ...data, ...changes }
  for (const listener of listeners) listener()
}

/** Asks every agent that's signed in what it offers, which also keeps the model picker current. */
export async function loadAgents(): Promise<void> {
  try {
    const statuses = await window.lemonade.getAgents()
    const ready = statuses.filter(({ state }) => state === 'signedIn' || state === 'unknown')
    const details = Object.fromEntries(ready.map(({ agent }) => [agent, data.details[agent] ?? {}]))
    change({ statuses, details, statusError: undefined })
    await Promise.all(
      ready.map(async ({ agent }) => {
        const state: DetailState = await window.lemonade.getAgentDetails(agent).then(
          (details) => ({ details }),
          (cause: unknown) => ({ error: describeError(cause) }),
        )
        change({ details: { ...data.details, [agent]: state } })
        if (state.details) saveModels(agent, state.details.models)
      }),
    )
    saveAgents(data)
  } catch (cause) {
    change({ statusError: describeError(cause) })
  }
}

async function loadReport(): Promise<void> {
  const days = lastDays()
  try {
    change({ report: await window.lemonade.getUsage(days.map((day) => day.getTime())), days, reportError: undefined })
    saveReport(data)
  } catch (cause) {
    change({ reportError: describeError(cause) })
  }
}

async function load(): Promise<void> {
  change({ checking: true })
  await Promise.all([loadAgents(), loadReport()])
  change({ checking: false })
}

/** Checks everything again. After an account changes, that has to start after the change. */
export async function refreshAgents(changed = false): Promise<void> {
  if (changed) await pending
  pending ??= load().finally(() => (pending = undefined))
  return pending
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Refreshes now, whenever `working` changes, and every few minutes. */
export function useAgentData(working: string): AgentData {
  useEffect(() => {
    void refreshAgents()
    const timer = setInterval(() => !document.hidden && void refreshAgents(), REFRESH)
    return () => clearInterval(timer)
  }, [working])
  return useSyncExternalStore(subscribe, () => data)
}

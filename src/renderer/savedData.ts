import type { AgentData } from './agentData.ts'
import { DAYS } from './usageData.ts'

type SavedAgents = Pick<AgentData, 'statuses' | 'details'>
type SavedReport = Pick<AgentData, 'report' | 'days'>

// Apart, because the main window only checks the agents, and may have an older report than the usage window saved.
// A change to what's in them needs new names, so what an older version saved isn't read.
const AGENTS_KEY = 'agents.1'
const REPORT_KEY = 'report.1'

function read(key: string): any {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Without it, the next window only starts empty.
  }
}

/** Errors are left out, because they may be over by the next time. */
export function saveAgents({ statuses, details }: SavedAgents): void {
  const answered = Object.entries(details).flatMap(([agent, { details }]) => (details ? [[agent, { details }]] : []))
  write(AGENTS_KEY, { statuses, details: Object.fromEntries(answered) })
}

export function saveReport({ report, days }: SavedReport): void {
  write(REPORT_KEY, { report, days: days.map((day) => day.getTime()) })
}

/** What was found last, to show until it has been checked again. */
export function loadSaved(): Partial<SavedAgents & SavedReport> {
  const agents = read(AGENTS_KEY)
  const saved = read(REPORT_KEY)
  return {
    ...(Array.isArray(agents?.statuses) && agents.details && { statuses: agents.statuses, details: agents.details }),
    ...(Array.isArray(saved?.report?.rows) &&
      Array.isArray(saved.report.sessions) &&
      saved.days?.length === DAYS && { report: saved.report, days: saved.days.map((day: number) => new Date(day)) }),
  }
}

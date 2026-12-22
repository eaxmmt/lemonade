import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { AgentDetails, AgentStatus, UsageReport } from '../shared.ts'
import { loadSaved, saveAgents, saveReport } from './savedData.ts'
import { lastDays } from './usageData.ts'

const saved = new Map<string, string>()
let full = false

beforeEach(() => {
  saved.clear()
  full = false
  globalThis.localStorage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error('Full')
      saved.set(key, value)
    },
  } as Storage
})

const statuses: AgentStatus[] = [{ agent: 'codex', state: 'signedIn', path: null, version: null, account: null, plan: null }]
const details: AgentDetails = {
  account: null,
  plan: null,
  limits: [{ name: 'Weekly', percent: 40, resetsAt: 1, hours: 168 }],
  resets: null,
  models: [],
}
const report: UsageReport = { rows: [], sessions: [{ agent: 'codex', day: 89 }] }

test('what was found last is there the next time', () => {
  const days = lastDays()
  saveAgents({ statuses, details: { codex: { details } } })
  saveReport({ report, days })
  assert.deepEqual(loadSaved(), { statuses, details: { codex: { details } }, report, days })
})

test('an error is not kept', () => {
  saveAgents({ statuses, details: { codex: { details }, claude: { error: 'Offline' } } })
  assert.deepEqual(loadSaved().details, { codex: { details } })
})

test('nothing, or something broken, starts empty', () => {
  assert.deepEqual(loadSaved(), {})
  saveAgents({ statuses, details: {} })
  saveReport({ report, days: lastDays() })
  for (const key of saved.keys()) saved.set(key, '{"report":{')
  assert.deepEqual(loadSaved(), {})
  for (const key of saved.keys()) saved.set(key, '{"report":{"rows":[]},"statuses":3}')
  assert.deepEqual(loadSaved(), {})
})

test('full storage does not fail the check', () => {
  full = true
  saveReport({ report, days: lastDays() })
  assert.deepEqual(loadSaved(), {})
})

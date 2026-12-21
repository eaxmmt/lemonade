import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import type { Agent } from '../shared.ts'
import { createUpdater } from './updates.ts'

/** Updates with a script in place of the agents. Only Claude Code and Codex are installed, and both are behind. */
function updaterWith(script: string, { isBusy = (_agent: Agent): boolean => false, installs = true } = {}) {
  const started: Agent[] = []
  const versions: Record<Agent, string | null> = { claude: '1.9.0', codex: '1.9.0', antigravity: null }
  const latest = { version: '1.10.0', offline: false }
  let changes = 0
  const updater = createUpdater(isBusy, () => changes++, {
    start(agent) {
      started.push(agent)
      if (installs) versions[agent] = latest.version
      return spawn(process.execPath, ['-e', script])
    },
    getVersion: async (agent) => versions[agent],
    async getLatestVersion() {
      if (latest.offline) throw new Error('No internet.')
      return latest.version
    },
  })
  const found = () => updater.getUpdates().map(({ agent }) => agent).sort()
  return { ...updater, started, versions, latest, found, countChanges: () => changes }
}

test('new versions are found, but only installed when asked', async () => {
  const updater = updaterWith('')
  await updater.look()
  assert.deepEqual(updater.found(), ['claude', 'codex'])
  assert.equal(updater.countChanges(), 2)
  await updater.look()
  assert.equal(updater.countChanges(), 2)
  assert.deepEqual(updater.started, [])
  await updater.updateAgents()
  assert.deepEqual(updater.started.sort(), ['claude', 'codex'])
  assert.deepEqual(updater.found(), [])
})

test('an update stays known while offline, and goes away once installed elsewhere', async () => {
  const updater = updaterWith('')
  await updater.look()
  updater.latest.offline = true
  await updater.look()
  assert.deepEqual(updater.found(), ['claude', 'codex'])
  updater.latest.offline = false
  updater.versions.claude = '1.10.0'
  await updater.look()
  assert.deepEqual(updater.found(), ['codex'])
})

test('an agent is never updated while it works', async () => {
  const updater = updaterWith('', { isBusy: (agent) => agent === 'codex' })
  await updater.look()
  await updater.updateAgents()
  assert.deepEqual(updater.started, ['claude'])
  assert.deepEqual(updater.found(), ['codex'])
})

test('a failed update says why, and can be tried again', async () => {
  const updater = updaterWith(`console.error('Checking…\\nNo internet.'); process.exitCode = 1`, { installs: false })
  await updater.look()
  await updater.updateAgents()
  assert.deepEqual(updater.getUpdates().map(({ updating, error }) => [updating, error]), [[false, 'No internet.'], [false, 'No internet.']])
  // Looking again doesn't hide it.
  await updater.look()
  assert.equal(updater.getUpdates()[0]?.error, 'No internet.')
  await updater.updateAgents()
  assert.equal(updater.started.length, 4)
})

test('an updater that changes nothing has failed', async () => {
  const updater = updaterWith('', { installs: false })
  await updater.look()
  await updater.updateAgents()
  assert.equal(updater.getUpdates()[0]?.error, "It's still version 1.9.0.")
})

test('a turn waits for its own agent to be updated, unless it is stopped', async () => {
  const updater = updaterWith('setTimeout(() => {}, 300)', { isBusy: (agent) => agent !== 'codex' })
  await updater.look()
  let finished = false
  const updated = updater.updateAgents().then(() => (finished = true))
  assert.equal(updater.getUpdates().find(({ agent }) => agent === 'codex')?.updating, true)
  await updater.whenReady('claude', new AbortController().signal)
  const stop = new AbortController()
  const stopped = updater.whenReady('codex', stop.signal)
  stop.abort()
  await stopped
  assert.equal(finished, false)
  await updater.whenReady('codex', new AbortController().signal)
  await updated
  assert.deepEqual(updater.found(), ['claude'])
})

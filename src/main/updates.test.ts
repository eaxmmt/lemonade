import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import type { Agent } from '../shared.ts'
import { createUpdater } from './updates.ts'

/** Updates with a script in place of the agents. */
function updaterWith(script: string, isBusy: (agent: Agent) => boolean = () => false) {
  const started: Agent[] = []
  const updater = createUpdater(isBusy, (agent) => {
    started.push(agent)
    return spawn(process.execPath, ['-e', script])
  })
  return { ...updater, started }
}

test('each agent is updated once until it is due again, and never while it works', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 })
  let busy = true
  const updater = updaterWith('', (agent) => busy && agent === 'codex')
  await updater.look()
  assert.deepEqual(updater.started, ['claude', 'antigravity'])
  busy = false
  await updater.look()
  assert.deepEqual(updater.started, ['claude', 'antigravity', 'codex'])
  t.mock.timers.setTime(7 * 60 * 60_000)
  await updater.look()
  assert.equal(updater.started.length, 6)
})

test('a failed update says why, and a missing agent is not a failure', async () => {
  const updater = updaterWith(`console.error('Checking…\\nNo internet.'); process.exitCode = 1`)
  await updater.look()
  assert.equal(updater.getError('codex'), 'No internet.')
  const missing = createUpdater(() => false, () => null)
  await missing.look()
  assert.equal(missing.getError('codex'), null)
})

test('a turn waits for its own agent to be updated, unless it is stopped', async () => {
  const updater = updaterWith('setTimeout(() => {}, 300)', (agent) => agent !== 'codex')
  let finished = false
  const looked = updater.look().then(() => (finished = true))
  await updater.whenReady('claude', new AbortController().signal)
  const stop = new AbortController()
  const stopped = updater.whenReady('codex', stop.signal)
  stop.abort()
  await stopped
  assert.equal(finished, false)
  await updater.whenReady('codex', new AbortController().signal)
  await looked
  assert.equal(updater.getError('codex'), null)
})

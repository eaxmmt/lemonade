import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAppUpdater } from './appUpdate.ts'

function updaterWith({ busy = false } = {}) {
  const listeners: Record<string, (value: unknown) => void> = {}
  const releases = { version: '0.2.0', newer: true, offline: false, broken: false }
  const calls: string[] = []
  const source = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    async checkForUpdates() {
      if (releases.offline) throw new Error('No internet.')
      return { isUpdateAvailable: releases.newer, updateInfo: { version: releases.version } }
    },
    async downloadUpdate() {
      calls.push('download')
      listeners['download-progress']!({ percent: 40.2 })
      listeners['download-progress']!({ percent: 40.9 })
      if (releases.broken) {
        const error = new Error('404 Not Found\nheaders')
        listeners['error']!(error)
        throw error
      }
    },
    quitAndInstall: (silent: boolean, run: boolean) => calls.push(`install ${silent} ${run}`),
    on: (name: string, listener: (value: unknown) => void) => (listeners[name] = listener),
  }
  const seen: string[] = []
  const updater = createAppUpdater(source as never, () => busy, () => {
    const { stage, percent } = updater.getUpdate()!
    seen.push(`${stage} ${percent}`)
  })
  return { ...updater, releases, calls, seen, source, listeners }
}

test('a new version is only downloaded when asked, and installed when asked again', async () => {
  const updater = updaterWith()
  assert.deepEqual([updater.source.autoDownload, updater.source.autoInstallOnAppQuit], [false, false])
  await updater.look()
  await updater.look()
  assert.deepEqual([updater.seen, updater.calls], [['found 0'], []])
  await updater.updateApp()
  assert.deepEqual(updater.seen, ['found 0', 'downloading 0', 'downloading 40', 'ready 100'])
  // A newer release doesn't replace one that's ready.
  updater.releases.version = '0.3.0'
  await updater.look()
  assert.equal(updater.getUpdate()?.version, '0.2.0')
  await updater.updateApp()
  assert.deepEqual(updater.calls, ['download', 'install true true'])
})

test('nothing is offered while offline or up to date', async () => {
  const updater = updaterWith()
  updater.releases.offline = true
  await updater.look()
  updater.releases.offline = false
  updater.releases.newer = false
  await updater.look()
  await updater.updateApp()
  assert.deepEqual([updater.getUpdate(), updater.calls], [null, []])
})

test('a failed download says why and can be tried again', async () => {
  const updater = updaterWith()
  await updater.look()
  updater.releases.broken = true
  await updater.updateApp()
  assert.deepEqual([updater.getUpdate()?.stage, updater.getUpdate()?.error], ['found', '404 Not Found'])
  updater.releases.broken = false
  await updater.updateApp()
  assert.deepEqual([updater.getUpdate()?.stage, updater.getUpdate()?.error], ['ready', null])
  updater.listeners['error']!(new Error("The installer couldn't start."))
  assert.deepEqual([updater.getUpdate()?.stage, updater.getUpdate()?.error], ['ready', "The installer couldn't start."])
})

test("Lemonade doesn't restart while something is working", async () => {
  const updater = updaterWith({ busy: true })
  await updater.look()
  await updater.updateApp()
  await assert.rejects(updater.updateApp(), /no thread is working/)
  assert.deepEqual(updater.calls, ['download'])
})

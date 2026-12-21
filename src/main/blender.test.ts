import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import { findBlender, watchBlender, wouldSkipImport } from './blender.ts'

function tempFolder(t: TestContext): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  t.after(() => rmSync(folder, { recursive: true }))
  return folder
}

function addFile(...parts: string[]): void {
  const file = path.join(...parts)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, '')
}

test('it notices Blender opening, closing and opening again', async (t) => {
  const sockets = new Set<Socket>()
  const server = createServer((socket) => sockets.add(socket.on('error', () => {})))
  const listen = (port: number) => new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  await listen(0)
  const { port } = server.address() as { port: number }

  let changed = () => {}
  const nextChange = () => new Promise<void>((resolve) => (changed = resolve))
  let change = nextChange()
  const blender = watchBlender(() => changed(), { port, interval: 10 })
  t.after(() => {
    blender.stop()
    server.close()
  })
  assert.equal(blender.isOpen(), false)
  await change
  assert.equal(blender.isOpen(), true)

  change = nextChange()
  server.close()
  for (const socket of sockets) socket.destroy()
  await change
  assert.equal(blender.isOpen(), false)

  change = nextChange()
  await listen(port)
  await change
  assert.equal(blender.isOpen(), true)
})

test('the newest installed Blender is used', (t) => {
  const folder = tempFolder(t)
  assert.equal(findBlender(path.join(folder, 'none')), null)
  assert.equal(findBlender(folder), null)
  addFile(folder, 'Blender 4.9', 'blender.exe')
  addFile(folder, 'Blender 4.10', 'blender.exe')
  // Left behind by an uninstall.
  addFile(folder, 'Blender 5.3', 'readme.html')
  assert.deepEqual(findBlender(folder), { file: path.join(folder, 'Blender 4.10', 'blender.exe'), version: '4.10' })
})

test("a new Blender keeps its offer to bring over an older one's settings", (t) => {
  const folder = tempFolder(t)
  assert.equal(wouldSkipImport(path.join(folder, 'none'), '5.3'), false)
  addFile(folder, '5.3', 'scripts', 'addons', 'blender_mcp.py')
  assert.equal(wouldSkipImport(folder, '5.3'), false)
  addFile(folder, '4.2', 'config', 'userpref.blend')
  assert.equal(wouldSkipImport(folder, '5.3'), true)
  addFile(folder, '5.3', 'config', 'userpref.blend')
  assert.equal(wouldSkipImport(folder, '5.3'), false)
})

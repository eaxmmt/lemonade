import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import { blenderRefusal, blenderTools, createBlenderSetup, findBlender } from './blender.ts'
import type { AskBlender } from './blenderLink.ts'
import type { OwnServer } from './servers.ts'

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

test('only an open Blender gives tools, and only looking skips asking', async (t) => {
  assert.equal(blenderTools(() => null, 'D:\\obby'), null)
  const folder = tempFolder(t)
  const asked: unknown[] = []
  let blender: AskBlender | null = async (...call) => (asked.push(call), { text: 'Done.' })
  const { reading, servers } = blenderTools(() => blender, folder)!
  assert.deepEqual(reading, ['mcp__lemonade_blender__get_scene_info', 'mcp__lemonade_blender__look'])
  const { call } = servers['lemonade_blender'] as OwnServer
  const { signal } = new AbortController()
  assert.deepEqual(await call('run_script', { code: 'x' }, signal), { text: 'Done.' })
  assert.deepEqual(asked, [['run_script', { code: 'x' }]])
  await assert.rejects(call('quit', {}, signal), /no tool/)
  blender = null
  await assert.rejects(call('look', {}, signal), /isn't open/)
})

test("models are only exported into the thread's folder", async (t) => {
  const folder = tempFolder(t)
  const files: unknown[] = []
  const { servers } = blenderTools(() => async (_command, params) => (files.push(params), { text: '' }), folder)!
  const save = (file: unknown) => (servers['lemonade_blender'] as OwnServer).call('export_model', { file, objects: ['Tree'] }, new AbortController().signal)
  await save('models/tree.glb')
  await save(path.join(folder, 'tree.FBX'))
  assert.deepEqual(files, [{ file: path.join(folder, 'models', 'tree.glb'), objects: ['Tree'] }, { file: path.join(folder, 'tree.FBX'), objects: ['Tree'] }])
  assert(existsSync(path.join(folder, 'models')))
  for (const file of ['../tree.glb', 'C:\\tree.glb', '\\\\server\\share\\tree.glb', '.git/tree.glb', 'tree.py', undefined]) await assert.rejects(save(file), /export/i, String(file))
  assert.equal(files.length, 2)
})

test('a thread is refused while another has Blender, and other tools never take it', () => {
  const busy = () => false
  assert.match(blenderRefusal('mcp__lemonade_blender__look', busy) ?? '', /Another thread/)
  assert.equal(blenderRefusal('mcp__lemonade_blender__look', () => true), null)
  assert.equal(blenderRefusal('Bash', () => assert.fail()), null)
})

test('the newest installed Blender is used', (t) => {
  const folder = tempFolder(t)
  assert.equal(findBlender(path.join(folder, 'none')), null)
  assert.equal(findBlender(folder), null)
  addFile(folder, 'Blender 4.9', 'blender.exe')
  addFile(folder, 'Blender 4.10', 'blender.exe')
  // Left behind by an uninstall.
  addFile(folder, 'Blender 5.3', 'readme.html')
  assert.equal(findBlender(folder), '4.10')
})

test('the add-on goes where Blender starts it, and is only updated if it was set up', (t) => {
  const settings = tempFolder(t)
  assert.equal(createBlenderSetup('', () => null, settings).getBlender(), 'missing')
  const old = createBlenderSetup('old', () => '5.3', settings)
  old.updateBlender()
  assert.equal(old.getBlender(), 'notSetUp')
  old.setUpBlender()
  assert.equal(old.getBlender(), 'ready')
  createBlenderSetup('new', () => '5.3', settings).updateBlender()
  assert.equal(readFileSync(path.join(settings, '5.3', 'scripts', 'startup', 'lemonade_blender.py'), 'utf8'), 'new')
})

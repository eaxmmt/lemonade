import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createVault } from './vault.ts'

test('vault selection persists and reads only visible Markdown inside the selected root', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'lemonade-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = path.join(dir, 'Notes')
  await mkdir(path.join(root, 'Work'), { recursive: true })
  for (const name of ['Work/Test.md', '.hidden.md', 'image.png']) await writeFile(path.join(root, name), 'hello')
  const settings = path.join(dir, 'selection')
  const vault = createVault(settings, async () => root, async () => Buffer.alloc(0))
  assert.equal(await vault.listVault(false), null)
  const selected = (await vault.listVault(true))!
  assert.deepEqual(selected.files, ['Work/Test.md'])
  const reopened = createVault(settings, async () => null, async () => Buffer.alloc(0))
  assert.deepEqual(await reopened.listVault(true), selected)
  assert.equal(await reopened.readNote(selected.root, 'Work/Test.md'), 'hello')
  for (const name of ['../other.md', '.hidden.md', 'image.png', 'C:/other.md']) {
    await assert.rejects(vault.readNote(selected.root, name), /current vault/)
  }
  await assert.rejects(vault.readNote(dir, 'other.md'), /current vault/)
})

test('screenshots persist separately from notes and stay in the active vault', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'lemonade-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = path.join(dir, 'Notes')
  await mkdir(root)
  let captures = 0
  const vault = createVault(path.join(dir, 'selection'), async () => root, async () => Buffer.from([++captures]))
  const selected = (await vault.listVault(true))!
  await assert.rejects(vault.takeScreenshot(dir))
  const shot = await vault.takeScreenshot(selected.root)
  assert.deepEqual(shot.data, new Uint8Array([1]))
  assert.deepEqual(await vault.listVault(false), { ...selected, screenshots: [shot.file] })
  assert.deepEqual(await vault.readScreenshot(selected.root, shot.file), shot.data)
  for (const file of ['other.png', 'Screenshots/../other.png', 'Screenshots/.hidden.png', 'Screenshots/test.md']) {
    await assert.rejects(vault.readScreenshot(selected.root, file))
  }
  await assert.rejects(vault.readScreenshot(dir, shot.file))
})

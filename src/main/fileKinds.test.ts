import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { inspectFile } from './fileKinds.ts'

test('only files that are safe to open go to their own app', async (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  mkdirSync(path.join(folder, 'src'))
  writeFileSync(path.join(folder, 'src', 'a.luau'), 'print(1)')
  writeFileSync(path.join(folder, 'run.bat'), 'echo hi')
  writeFileSync(path.join(folder, 'game.exe'), 'MZ\0')
  writeFileSync(path.join(folder, 'Map.PNG'), '\0')
  const kind = async (file: string) => (await inspectFile(folder, file)).kind

  assert.deepEqual(await inspectFile(folder, 'src/a.luau'), { full: path.join(folder, 'src', 'a.luau'), kind: 'text' })
  assert.equal(await kind(path.join(folder, 'run.bat')), 'text')
  assert.equal(await kind('game.exe'), 'other')
  assert.equal(await kind('Map.PNG'), 'app')
  assert.equal(await kind('src'), 'app')
  await assert.rejects(kind('gone.ts'), /doesn't exist/)
  await assert.rejects(kind('//server/share/a.png'), /network/)
  await assert.rejects(kind('\\\\server\\share\\a.png'), /network/)
})

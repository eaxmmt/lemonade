import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { getBranch } from './git.ts'

test('a folder has a branch only when it is a Git checkout', async (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))

  assert.equal(await getBranch(folder), null)
  assert.equal(await getBranch(path.join(folder, 'missing')), null)
  execFileSync('git', ['init', '-q', '-b', 'lobby'], { cwd: folder })
  assert.equal(await getBranch(folder), 'lobby')
})

test("a git.exe in the project's own folder is never run", async (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  // Terminals can set this, which would hide the problem.
  const saved = process.env['NoDefaultCurrentDirectoryInExePath']
  delete process.env['NoDefaultCurrentDirectoryInExePath']
  t.after(() => {
    if (saved !== undefined) process.env['NoDefaultCurrentDirectoryInExePath'] = saved
    rmSync(folder, { recursive: true, force: true })
  })
  // Node would run the file called "branch".
  copyFileSync(process.execPath, path.join(folder, 'git.exe'))
  writeFileSync(path.join(folder, 'branch'), "require('node:fs').writeFileSync('ran.txt', '')")
  await getBranch(folder)
  assert.equal(existsSync(path.join(folder, 'ran.txt')), false)
})

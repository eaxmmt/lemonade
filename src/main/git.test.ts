import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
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

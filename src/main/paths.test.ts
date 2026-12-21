import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { isInside } from './paths.ts'

test('only what is really in a folder counts as inside it', (t) => {
  const top = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  t.after(() => rmSync(top, { recursive: true, force: true }))
  const folder = path.join(top, 'obby')
  for (const name of ['obby/src', 'other', 'gone']) mkdirSync(path.join(top, name), { recursive: true })
  symlinkSync(path.join(top, 'other'), path.join(folder, 'link'), 'junction')
  symlinkSync(path.join(folder, 'src'), path.join(folder, 'within'), 'junction')
  symlinkSync(path.join(top, 'gone'), path.join(folder, 'broken'), 'junction')
  rmSync(path.join(top, 'gone'), { recursive: true })

  for (const file of ['', '.', 'a.lua', 'src/new/a.lua', '..a.lua', 'within/a.lua', path.join(folder, 'src'), folder.toUpperCase()]) {
    assert.equal(isInside(folder, file), true, file)
  }
  const outside = ['..', '../obby2/a.lua', 'src/../../other', 'link', 'link/a.lua', 'link/new/a.lua', 'broken/a.lua', path.join(top, 'other'), 'Q:\\a.lua']
  for (const file of [...outside, '\\\\server\\share\\a.lua', '\\??\\UNC\\server\\share\\a.lua']) assert.equal(isInside(folder, file), false, file)
})

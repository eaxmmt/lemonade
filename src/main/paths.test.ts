import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { isInside, isPlainFile } from './paths.ts'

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

test("files that can make something run or instruct agents aren't plain, whatever name leads to them", (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  mkdirSync(path.join(folder, '.git', 'hooks'), { recursive: true })
  symlinkSync(path.join(folder, '.git'), path.join(folder, 'link'), 'junction')

  for (const file of ['a.lua', '.gitignore', 'src/new/a.lua', 'git/a.lua', 'docs/agents-guide.md', 'cursor/a.lua', '.github.md']) assert.equal(isPlainFile(folder, file), true, file)
  const others = ['.git/hooks/pre-commit', '.GIT./config', 'link/hooks/pre-commit', '.git::$INDEX_ALLOCATION/config', '.claude::$INDEX_ALLOCATION/settings.json', '.claude/settings.json', '.mcp.json', '../a.lua']
  others.push('.github/workflows/ci.yml', '.cursor/mcp.json', '.windsurf/a.json', '.zed/settings.json', '.idea/a.xml', '.devcontainer/devcontainer.json', '.devcontainer.json', '.envrc', '.cursorrules')
  others.push('CLAUDE.md', 'src/claude.local.md', 'AGENTS.md', 'AGENTS.override.md', 'GEMINI.md')
  // Not every drive makes short names.
  if (existsSync(path.join(folder, 'GIT~1'))) others.push('GIT~1/hooks/pre-commit')
  for (const file of others) assert.equal(isPlainFile(folder, file), false, file)
})

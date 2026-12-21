import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { readInstructions } from './instructions.ts'

test("a project's instructions are read from the top of its checkout down, and no higher", (t) => {
  const top = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  t.after(() => rmSync(top, { recursive: true, force: true }))
  const folder = path.join(top, 'repo', 'game')
  mkdirSync(path.join(folder, '.claude'), { recursive: true })
  const write = (file: string, text: string) => writeFileSync(path.join(top, file), text)
  write('CLAUDE.md', 'above')
  assert.equal(readInstructions('claude', folder), null)

  write('repo/CLAUDE.md', 'first')
  write('repo/game/.claude/CLAUDE.md', 'second')
  write('repo/game/AGENTS.md', 'skipped')
  write('repo/game/AGENTS.override.md', 'instead')
  // Not a checkout yet, so only the folder's own count.
  assert.doesNotMatch(readInstructions('claude', folder)!, /first/)
  mkdirSync(path.join(top, 'repo', '.git'))
  assert.match(readInstructions('claude', folder)!, /first[^]*second/)
  assert.doesNotMatch(readInstructions('claude', folder)!, /above|instead/)
  assert.match(readInstructions('codex', folder)!, /instead/)
  assert.doesNotMatch(readInstructions('codex', folder)!, /skipped/)

  write('repo/CLAUDE.md', 'x'.repeat(1_000_000))
  assert(readInstructions('claude', folder)!.length < 50_000)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { describeCall, shorten } from './steps.ts'

test('a call says what it is about, with files as seen from the folder', () => {
  const about = (tool: string, input: object) => {
    const { kind, subject } = describeCall(tool, input as Record<string, unknown>, 'C:\\obby')
    return [kind, subject]
  }
  assert.deepEqual(about('Edit', { file_path: 'c:\\obby\\src\\a.lua' }), ['edit', 'src\\a.lua'])
  assert.deepEqual(about('Read', { file_path: 'C:\\obby2\\a.lua' }), ['read', 'C:\\obby2\\a.lua'])
  assert.deepEqual(about('Read', { file_path: 'D:\\a.lua' }), ['read', 'D:\\a.lua'])
  assert.deepEqual(about('mcp__Roblox_Studio__multi_edit', { file_path: 'game.Jump', edits: [] }), ['edit', 'game.Jump'])
  assert.deepEqual(about('mcp__my_docs__find', { q: 1 }), ['tool', "my_docs's find"])
  assert.deepEqual(about('mcp__lemonade_threads__delegate', { agent: 'codex', task: 'Review it' }), ['agent', 'Review it'])
  // Whatever a tool is given, a step still has a name.
  assert.deepEqual(about('Grep', { pattern: 5 }), ['search', 'Grep'])
})

test('long output keeps its start and end', () => {
  const { output } = shorten({ output: `first${'x'.repeat(20_000)}last` })
  assert.match(output!, /^first[^]*characters left out[^]*last$/)
  assert.equal(shorten({ subject: ' a\n  b ' }).subject, 'a b')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readChange, readPatch, readTexts } from './changes.ts'

test('reads what file edits and Studio script edits changed', () => {
  const file = 'D:\\obby\\a.lua'
  const created = { type: 'create', filePath: file, content: 'one\r\n\r\ntwo\r\n', structuredPatch: [] }
  assert.deepEqual(readChange('Write', {}, created), {
    file, inStudio: false, added: 3, removed: 0, lines: ['+one', '+', '+two'],
  })
  const structuredPatch = [{ oldStart: 4, newStart: 4, lines: [' one', '-two', '+TWO'] }]
  assert.deepEqual(readChange('Edit', {}, { filePath: file, structuredPatch }), {
    file, inStudio: false, added: 1, removed: 1, lines: ['@@ line 4', ' one', '-two', '+TWO'],
  })
  const edits = [{ old_string: '', new_string: 'x' }, { old_string: 'a\nb', new_string: '', replace_all: true }]
  assert.deepEqual(readChange('mcp__Roblox_Studio__multi_edit', { file_path: 'game.Jump', edits }, []), {
    file: 'game.Jump', inStudio: true, added: 1, removed: 2, lines: ['+x', '@@ every match', '-a', '-b'],
  })
  assert.equal(readChange('Bash', { command: 'dir' }, {}), null)
})

test('reads what a Codex patch changed', () => {
  const diff = '@@ -1,2 +4,2 @@ local x\n one\n-two\n+TWO\n\\ No newline at end of file\n'
  assert.deepEqual(readPatch({ path: 'a.lua', kind: { type: 'update', move_path: null }, diff }), {
    file: 'a.lua', inStudio: false, added: 1, removed: 1, lines: ['@@ line 4', ' one', '-two', '+TWO'],
  })
  assert.equal(readPatch({ path: 'a.lua', kind: { type: 'update', move_path: 'b.lua' }, diff }).file, 'b.lua')
  assert.deepEqual(readPatch({ path: 'a.lua', kind: { type: 'add' }, diff: '-- hi\n\nx\n' }).lines, ['+-- hi', '+', '+x'])
  assert.deepEqual(readPatch({ path: 'a.lua', kind: { type: 'delete' }, diff: 'x\n' }).lines, ['-x'])
})

test('a huge change is cut, but still counted in full', () => {
  const content = 'x\n'.repeat(5000)
  const change = readChange('Write', {}, { type: 'create', filePath: 'a', content, structuredPatch: [] })
  assert.equal(change?.added, 5000)
  assert.equal(change?.lines.length, 1001)
  assert.equal(change?.lines.at(-1), '@@ 4000 more lines')
})

test('finds what changed between two versions of a file', () => {
  const before = 'one\ntwo\n3\n4\n5\n6\n7\n8\n9\nten\n'
  const change = readTexts('a.txt', before, before.replace('two', 'TWO').replace('ten', 'TEN'))
  assert.deepEqual([change.added, change.removed], [2, 2])
  assert.deepEqual(change.lines.filter((line) => line.startsWith('@@')), ['@@ line 1', '@@ line 7'])
  assert.deepEqual(change.lines.filter((line) => /^[+-]/.test(line)).toSorted(), ['+TEN', '+TWO', '-ten', '-two'])
  assert.deepEqual(readTexts('a.txt', null, 'a\nb\n').lines, ['+a', '+b'])
  assert.deepEqual(readTexts('a.txt', 'a\n', 'a\n').lines, [])
  assert.deepEqual(readTexts('a.txt', '', 'a\nb\n').lines, ['@@ line 1', '+a', '+b'])
  assert.deepEqual(readTexts('a.txt', 'a\nb\n', '').lines, ['@@ line 1', '-a', '-b'])
})

test('both versions can be put together from what changed', () => {
  let seed = 1
  const random = (most: number) => (seed = (seed * 48271) % 2147483647) % most
  for (let round = 0; round < 500; round++) {
    const text = () => Array.from({ length: random(9) }, () => `${'abc'[random(3)]}\n`).join('')
    const [before, after] = [text(), text()]
    // Few enough lines that all of them are near a change.
    const { lines } = readTexts('a.txt', before, after)
    const without = (sign: string) => lines.filter((line) => !line.startsWith('@@') && !line.startsWith(sign)).map((line) => `${line.slice(1)}\n`).join('')
    if (lines.length === 0) assert.equal(before, after)
    else if (!lines.slice(1).some((line) => line.startsWith('@@')) && lines[0] === '@@ line 1' && before.length < 9 && after.length < 9) {
      assert.deepEqual([without('+'), without('-')], [before, after])
    }
  }
})

test('rewriting a huge file is compared without running out of memory', () => {
  const lines = (word: string) => Array.from({ length: 20_000 }, (_, index) => `${word} ${index}\n`).join('')
  const change = readTexts('a.txt', lines('old'), lines('new'))
  assert.deepEqual([change.added, change.removed, change.lines.length], [20_000, 20_000, 1001])
  const small = readTexts('a.txt', lines('old'), lines('old').replace('old 15000', 'new'))
  assert.deepEqual([small.added, small.removed], [1, 1])
})

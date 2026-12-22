import assert from 'node:assert/strict'
import { test } from 'node:test'
import { colorCode, colorDiff, GRAMMARS, splitDiff, type Token } from './colors.ts'
import { findLanguage, languageOf, type Language } from './languages.ts'

const kindOf = (line: Token[], text: string) => line.find(([own]) => own.trim() === text)?.[1]
const textOf = (lines: Token[][]) => lines.map((line) => line.map(([text]) => text).join(''))

test('every language loads, and gives back the code as it was', async () => {
  const code = ['// "a" <b> # 1', '', '\tfunction x() { return 1 }  ', '@code { public int A => 2; }', '- a: [1, 2]']
  for (const language of Object.keys(GRAMMARS) as Language[]) assert.deepEqual(textOf(await colorCode(code, language)), code, language)
})

test('the languages of games have their parts told apart', async () => {
  const cases: [Language, string, Record<string, string>][] = [
    ['luau', 'local speed: number = 16 -- fast', { local: 'keyword', '16': 'number', '-- fast': 'comment' }],
    ['csharp', 'public class Jump : Component { string a = "b"; }', { public: 'keyword', Jump: 'type', Component: 'type', '"b"': 'string' }],
    ['cpp', 'int32 Count = 5; // all', { '5': 'number' }],
    ['gdscript', 'func _ready() -> void:', { func: 'keyword', _ready: 'function' }],
    ['hlsl', 'return float4(1, 0, 0, 1);', { return: 'keyword', '1': 'number' }],
    ['json', '{ "a": true }', { true: 'number' }],
    ['scss', '.hp { color: red; }', { color: 'variable' }],
  ]
  for (const [language, code, kinds] of cases) {
    const [line] = await colorCode([code], language)
    for (const [text, kind] of Object.entries(kinds)) assert.equal(kindOf(line!, text), kind, `${language}: ${text} in ${JSON.stringify(line)}`)
  }
})

test('a diff keeps its lines, and the old code never colors the new', async () => {
  const lines = ['@@ line 3', ' local a = 1', '-local b = [[', '+local b = 2', ' return b', '@@ line 40', '+end']
  const colored = await colorDiff(lines, 'luau')
  assert.deepEqual(textOf(colored), lines)
  assert.equal(kindOf(colored[3]!, 'local'), 'keyword')
  assert.equal(kindOf(colored[4]!, 'return'), 'keyword')
  assert.deepEqual(colored[0], [['@@ line 3', null]])
})

test('a diff is split into its old and new code', () => {
  assert.deepEqual(splitDiff(['@@ a', ' x', '-y', '+z', '@@ b', '+w']), [[1, 2], [1, 3], [5]])
  assert.deepEqual(splitDiff([]), [])
})

test('languages are found by what agents call them, and by file', () => {
  assert.equal(findLanguage('C#'), 'csharp')
  assert.equal(findLanguage('lua'), 'luau')
  assert.equal(findLanguage('constructor'), null)
  assert.equal(languageOf('C:\\game\\Player.CS'), 'csharp')
  assert.equal(languageOf('C:\\game\\.sbproj'), 'json')
  assert.equal(languageOf('C:\\game.d\\LICENSE'), null)
})

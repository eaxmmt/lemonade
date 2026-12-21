import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isReading } from './reading.ts'

const SHELL = String.raw`"C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"`
const read = (command: string, cwd = 'C:\\obby') => isReading(command, cwd, 'C:\\obby')
const run = (script: string, cwd?: string) => read(`${SHELL} -Command '${script}'`, cwd)

test('plain reads run without asking', () => {
  // Exactly as Codex sent them.
  assert(read(`${SHELL} -Command 'Get-Content a.txt | Select-Object -First 5'`))
  assert(read(`${SHELL} -NoProfile -Command 'Get-Content a.txt'`))
  assert(read(String.raw`${SHELL} -Command "Select-String -Path \"a.txt\" -Pattern 'two'"`))
  assert(read(String.raw`"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command ls`))
  for (const script of [String.raw`Get-ChildItem -Recurse C:\obby\src`, 'rg -n spawn src', 'cat a.lua, b.lua', 'rg -n --glob=*.lua "spawn point" src/lobby', 'ls src *.lua', 'ls .', 'cat "C:/obby/my notes.txt"']) {
    assert(run(script), script)
  }
  assert(run('ls', 'C:\\obby\\src'))
})

test('anything that could do more asks', () => {
  const scripts = [
    'Set-Content a.txt hi', 'node a.js', 'Get-Content a.txt; node a.js', 'Get-Content a.txt && node a.js', 'Get-Content a.txt | node -',
    'Get-Content a.txt > b.txt', 'Get-Content $(node a.js)', 'Get-Content (node a.js)', 'ls | ForEach-Object { node $_ }', 'ls | % Delete',
    'Get-Content a.txt\nnode a.js', 'Get-Content `\nnode', 'rg --pre node hi', 'rg --pre=node hi', 'rg -"-pre" node hi', 'rg -nz hi', 'rg "a|node b"',
    String.raw`Get-Content \\server\share\a.txt`, 'Get-Content //server/share/a.txt', 'Get-Content "//server/a"', 'ls env:', 'Get-Content -Path Env:KEY', 'git status', '',
  ]
  for (const script of scripts) assert.equal(run(script), false, script)
})

test('reading outside the folder asks', () => {
  for (const cwd of ['C:\\', 'C:\\other', '\\\\server\\share', '']) assert.equal(run('ls', cwd), false, cwd)
  const scripts = [
    String.raw`Get-Content C:\Users\me\.codex\auth.json`, 'cat C:/other/a.txt', 'cat a.txt, C:/other/a.txt', 'ls ..', String.raw`ls src\..\..\other`, 'ls "src/.. /../other"',
    String.raw`ls -Path:C:\other`, 'ls /', String.raw`ls \other`, 'cat D:a.txt', 'ls src | cat /a.txt', 'ls */a.txt',
    String.raw`rg x \??\UNC\server\share\a.txt`, String.raw`rg -f \??\UNC\server\share\a.txt x`, String.raw`rg -f\other\a.txt x`, 'rg --file=/other/a.txt x', 'rg -fC:/other/a.txt x',
    'rg -L x', 'rg -nL x', 'rg --follow x', 'rg "a b\\" "x C:/other"', "rg 'x\" C:/other \"y'",
  ]
  for (const script of scripts) assert.equal(run(script), false, script)
})

test('one more folder can be read, but nothing around it', () => {
  const run = (script: string, cwd = 'C:\\obby') => isReading(`${SHELL} -Command '${script}'`, cwd, 'C:\\obby', 'C:\\me\\skills')
  for (const script of [String.raw`Get-Content C:\me\skills\a\SKILL.md`, 'cat "C:/me/skills/a/SKILL.md", b.lua', 'rg -n hi C:/me/skills']) assert(run(script), script)
  for (const script of ['cat C:/me/a.txt', 'cat C:/me/skills/../a.txt', 'cat C:/me/skills2/a.txt', 'Set-Content C:/me/skills/a.md x']) assert.equal(run(script), false, script)
  assert.equal(run('ls', 'C:\\me\\skills'), false)
})

test('other shells ask, even with the same name', () => {
  for (const shell of [String.raw`"C:\\obby\\powershell.exe"`, 'powershell.exe', 'cmd.exe', String.raw`"D:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"`]) {
    assert.equal(read(`${shell} -Command 'ls'`), false, shell)
  }
  assert.equal(read(`${SHELL} -File 'ls'`), false)
  assert.equal(read(`${SHELL} -Command 'ls' 'x'; node`), false)
  assert.equal(read(''), false)
})

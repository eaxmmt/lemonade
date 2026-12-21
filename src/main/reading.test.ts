import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isReading } from './reading.ts'

const SHELL = String.raw`"C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"`
const run = (script: string) => isReading(`${SHELL} -Command '${script}'`)

test('plain reads run without asking', () => {
  // Exactly as Codex sent them.
  assert(isReading(`${SHELL} -Command 'Get-Content a.txt | Select-Object -First 5'`))
  assert(isReading(`${SHELL} -NoProfile -Command 'Get-Content a.txt'`))
  assert(isReading(String.raw`${SHELL} -Command "Select-String -Path \"a.txt\" -Pattern 'two'"`))
  assert(isReading(String.raw`"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command ls`))
  for (const script of [String.raw`Get-ChildItem -Recurse C:\obby\src`, 'rg -n spawn src', 'cat a.lua, b.lua']) assert(run(script), script)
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

test('other shells ask, even with the same name', () => {
  for (const shell of [String.raw`"C:\\obby\\powershell.exe"`, 'powershell.exe', 'cmd.exe', String.raw`"D:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"`]) {
    assert.equal(isReading(`${shell} -Command 'ls'`), false, shell)
  }
  assert.equal(isReading(`${SHELL} -File 'ls'`), false)
  assert.equal(isReading(`${SHELL} -Command 'ls' 'x'; node`), false)
  assert.equal(isReading(''), false)
})

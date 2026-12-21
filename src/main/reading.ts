import path from 'node:path'
import { isInside } from './paths.ts'

/** Codex runs everything with PowerShell. Only Windows' own or an installed one counts, not a copy an agent could have made. */
const SHELL =
  /^"?C:\\{1,2}(?:Windows\\{1,2}System32\\{1,2}WindowsPowerShell\\{1,2}v1\.0\\{1,2}powershell|Program Files\\{1,2}PowerShell\\{1,2}7\\{1,2}pwsh)\.exe"?(?: -NoProfile)? -Command (.+)$/i

/** Nothing that starts another command, runs code or writes a file: no ; & $ ( ) { } < > or backtick. */
const PLAIN = /^[\w .:\\/'"*?,=|-]+$/

const READERS = new Set(
  ['Get-Content', 'gc', 'cat', 'type', 'Get-ChildItem', 'gci', 'ls', 'dir', 'Get-Item', 'Test-Path', 'Get-Location', 'pwd']
    .concat(['Select-String', 'sls', 'rg', 'Select-Object', 'Measure-Object'])
    .map((name) => name.toLowerCase()),
)

/** What's between spaces, commas and pipes, with its quotes. */
const WORDS = /(?:'[^']*'|"[^"]*"|[^\s,|'"])+/g

/**
 * Whether a command that Codex wants to run in `cwd` only reads files in a thread's folder, so it needn't ask. Codex has its own idea of
 * that, but calls it a guess. This would rather ask too often. `other` is one more folder it may read, but not run in.
 */
export function isReading(command: string, cwd: string, folder: string, other?: string): boolean {
  const script = readScript(command)
  return script !== null && isReadingScript(script, cwd, folder, other)
}

/** The same for what PowerShell itself is given. */
export function isReadingScript(script: string, cwd: string, folder: string, other?: string): boolean {
  if (!PLAIN.test(script) || !path.isAbsolute(cwd) || !isInside(folder, cwd)) return false
  const bare = script.replace(/['"]/g, '')
  // Other computers, and drives that aren't disks, such as env: with its keys.
  if (/(^|[ =,:])[\\/]{2}/.test(bare) || /\w{2,}:/.test(bare)) return false
  const isRipgrep = /(^|[ |])rg /i.test(bare)
  // ripgrep can run other programs, and follow links out of the folder.
  if (isRipgrep && (/--(pre|hostname|search-zip|follow)|(^| )-\w*z/i.test(bare) || /(^| )-\w*L/.test(bare))) return false
  if (!script.match(WORDS)?.every((word) => [folder, other].some((folder) => folder && staysInside(word, isRipgrep, cwd, folder)))) return false
  return script.split('|').every((part) => READERS.has(part.trim().split(' ')[0]!.toLowerCase()))
}

/** Whether one word of a command can't be a path out of the folder. Unsure counts as no. */
function staysInside(word: string, isRipgrep: boolean, cwd: string, folder: string): boolean {
  // PowerShell passes quotes within quotes, and a backslash before one, to programs in a way that can split words.
  if (/'[^']*"[^']*'|"[^"]*'[^"]*"|\\['"]/.test(word)) return false
  const text = word.replace(/['"]/g, '')
  // ripgrep's long options can come with a value, as in --file=src.
  const value = text.startsWith('-') ? /^--[\w-]+=(.*)$/.exec(text)?.[1] : text
  if (value === undefined) return !/[\\/:]/.test(text)
  // Windows ignores some dots and spaces, so more than one can mean the folder above. A wildcard can match a link.
  if (/(^|[\\/:])[ .]*\.[ .]*\.[ .]*([\\/]|$)/.test(value) || (!isRipgrep && /[*?].*[\\/]/.test(value))) return false
  return isInside(folder, path.resolve(cwd, value))
}

/** What a command has PowerShell run. Null if that isn't clear. */
export function readScript(command: string): string | null {
  const text = SHELL.exec(command)?.[1] ?? ''
  const single = /^'([^']*)'$/.exec(text)?.[1]
  if (single !== undefined) return single
  return /^"((?:[^"\\]|\\.)*)"$/.exec(text)?.[1]?.replace(/\\(.)/g, '$1') ?? (/^[\w-]+$/.test(text) ? text : null)
}

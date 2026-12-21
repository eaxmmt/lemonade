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

/**
 * Whether a command that Codex wants to run only reads files, so it needn't ask. Codex has its own idea of
 * that, but calls it a guess. This would rather ask too often.
 */
export function isReading(command: string): boolean {
  const script = readScript(command)
  if (script === null || !PLAIN.test(script)) return false
  const bare = script.replace(/['"]/g, '')
  // Other computers, and drives that aren't disks, such as env: with its keys.
  if (/(^|[ =,:])[\\/]{2}/.test(bare) || /\w{2,}:/.test(bare)) return false
  // ripgrep can run other programs.
  if (/(^|[ |])rg /i.test(bare) && /--(pre|hostname|search-zip)|(^| )-\w*z/i.test(bare)) return false
  return script.split('|').every((part) => READERS.has(part.trim().split(' ')[0]!.toLowerCase()))
}

/** What a command has PowerShell run. Null if that isn't clear. */
export function readScript(command: string): string | null {
  const text = SHELL.exec(command)?.[1] ?? ''
  const single = /^'([^']*)'$/.exec(text)?.[1]
  if (single !== undefined) return single
  return /^"((?:[^"\\]|\\.)*)"$/.exec(text)?.[1]?.replace(/\\(.)/g, '$1') ?? (/^[\w-]+$/.test(text) ? text : null)
}

// Downloads the uv.exe that Lemonade ships, unless it's already there. It's too big to keep in Git.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const VERSION = '0.14.0'
const ZIP_SHA256 = '4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f'
/** Of the uv.exe in that zip. */
const EXE_SHA256 = '6f6a56ca3972fb9cee588969bb47ae8578c8a19e484eb3cb6bea3aeaca8f4646'

const resources = path.join(import.meta.dirname, '../resources')
const uv = path.join(resources, 'uv.exe')

function check(file: Buffer, sha256: string): void {
  if (createHash('sha256').update(file).digest('hex') !== sha256) throw new Error("The downloaded uv isn't the expected file.")
}

/** Goes by what the file is, because running it to ask its version would already trust it. */
function isCurrent(): boolean {
  return existsSync(uv) && createHash('sha256').update(readFileSync(uv)).digest('hex') === EXE_SHA256
}

if (!isCurrent()) {
  console.log(`Downloading uv ${VERSION}…`)
  const url = `https://github.com/astral-sh/uv/releases/download/${VERSION}/uv-x86_64-pc-windows-msvc.zip`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Couldn't download uv: ${response.status}`)
  const zip = Buffer.from(await response.arrayBuffer())
  check(zip, ZIP_SHA256)

  const folder = mkdtempSync(path.join(resources, 'uv-'))
  try {
    writeFileSync(path.join(folder, 'uv.zip'), zip)
    // Windows has its own tar, which reads zip files. Git's doesn't.
    execFileSync(path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', 'uv.zip', 'uv.exe'], { cwd: folder })
    check(readFileSync(path.join(folder, 'uv.exe')), EXE_SHA256)
    renameSync(path.join(folder, 'uv.exe'), uv)
  } finally {
    rmSync(folder, { recursive: true })
  }
}

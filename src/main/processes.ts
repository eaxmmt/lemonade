import { execFile, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import type { Readable } from 'node:stream'

/**
 * Finds a program on PATH, or in one of the other folders. By its name alone, Windows would first run one from
 * the working folder, which is a project's.
 */
export function findProgram(program: string, ...others: string[]): string | undefined {
  const folders = (process.env['PATH'] ?? '').split(path.delimiter).filter((folder) => path.isAbsolute(folder))
  return [...folders, ...others].map((folder) => path.join(folder, program)).find((file) => existsSync(file))
}

/** One of Windows' own programs, by its full path for the same reason. */
export const systemProgram = (...file: string[]) => path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', ...file)

/** What programs need to run, find the user's folders and reach the internet. */
const ENV_NAMES = [
  ...['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'OS', 'COMPUTERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE'],
  ...['USERNAME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'CommonProgramFiles'],
  ...['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'SSL_CERT_FILE', 'SSL_CERT_DIR'],
]

/** The environment for others' programs, without the rest of the user's, which can hold API keys. */
export function limitedEnv(added: Record<string, string> = {}): Record<string, string> {
  const kept = ENV_NAMES.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]]))
  return { ...Object.fromEntries(kept), ...added }
}

/** Whether a program is running, by its file name, such as blender.exe. */
export function isProgramRunning(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(systemProgram('tasklist.exe'), ['/fi', `imagename eq ${name}`, '/fo', 'csv', '/nh'], { windowsHide: true }, (_error, stdout) =>
      resolve(stdout.includes(name)),
    )
  })
}

/** Hears each line a process says. Node's own readline also splits at two rare characters that JSON can have within a line. */
export function onLines(output: Readable, hear: (line: string) => void): void {
  let parts: string[] = []
  output.setEncoding('utf8').on('data', (data: string) => {
    const [first, ...rest] = data.split('\n')
    parts.push(first!)
    for (const next of rest) {
      const line = parts.join('')
      parts = [next]
      hear(line)
    }
  })
}

/** Ends a process and everything it started. */
export function stop(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return
  spawnSync(systemProgram('taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, timeout: 5000 })
}

/** Lets a process end by itself once it gets no more input, or ends it if it doesn't. Resolves once it has ended. */
export function endInput(child: ChildProcess, time = 5000): Promise<void> {
  child.stdin!.end()
  // Without an ID, it never started.
  if (child.pid === undefined || child.exitCode !== null) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      stop(child)
      resolve()
    }, time)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

/** How long to wait for the rest of the output. What a process started can keep that open after it's gone. */
export const REST_TIME = 2000

interface Finished {
  code: number | null
  output: string
  errors: string
  /** It was stopped for taking too long. */
  late: boolean
}

/** Waits for a process to end, stopping it if it takes too long. Rejects if it couldn't start. */
export function finish(child: ChildProcess, time?: number): Promise<Finished> {
  let output = ''
  let errors = ''
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => (output += chunk))
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => (errors += chunk))
  let late = false
  let rest: NodeJS.Timeout | undefined
  return new Promise((resolve, reject) => {
    const settle = () => {
      clearTimeout(timer)
      clearTimeout(rest)
      child.stdout?.destroy()
      child.stderr?.destroy()
      resolve({ code: child.exitCode, output, errors: errors.trim(), late })
    }
    const settleSoon = () => (rest ??= setTimeout(settle, REST_TIME))
    const stopLate = () => {
      late = true
      stop(child)
      settleSoon()
    }
    const timer = time === undefined ? undefined : setTimeout(stopLate, time)
    child.on('error', (error) => {
      clearTimeout(timer)
      clearTimeout(rest)
      reject(error)
    })
    child.on('exit', settleSoon)
    child.on('close', settle)
  })
}

import { execFile, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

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

/** Whether a program is running, by its file name, such as blender.exe. */
export function isProgramRunning(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(systemProgram('tasklist.exe'), ['/fi', `imagename eq ${name}`, '/fo', 'csv', '/nh'], { windowsHide: true }, (_error, stdout) =>
      resolve(stdout.includes(name)),
    )
  })
}

/** Ends a process and everything it started. */
export function stop(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return
  spawnSync(systemProgram('taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true })
}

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
  const stopLate = () => {
    late = true
    stop(child)
  }
  const timer = time === undefined ? undefined : setTimeout(stopLate, time)
  return new Promise((resolve, reject) => {
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, output, errors: errors.trim(), late })
    })
  })
}

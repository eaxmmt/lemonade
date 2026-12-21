import { execFile, spawnSync, type ChildProcess } from 'node:child_process'

/** Whether a program is running, by its file name, such as blender.exe. */
export function isProgramRunning(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('tasklist.exe', ['/fi', `imagename eq ${name}`, '/fo', 'csv', '/nh'], { windowsHide: true }, (_error, stdout) =>
      resolve(stdout.includes(name)),
    )
  })
}

/** Ends a process and everything it started. */
export function stop(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return
  spawnSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true })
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

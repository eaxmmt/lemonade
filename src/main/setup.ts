import { execFile, spawn, spawnSync, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'
import type { ClaudeStatus } from '../shared.ts'
import { findClaude } from './claude.ts'

/** How long Claude Code gets to answer a question about itself. */
const ANSWER_TIME = 30_000

function startClaude(args: string[]): ChildProcessWithoutNullStreams | null {
  const claude = findClaude()
  // To Claude Code, this browser means none: it prints the sign-in page and leaves opening it to Lemonade.
  const env = { ...process.env, BROWSER: 'true' }
  return claude ? spawn(claude, args, { windowsHide: true, env }) : null
}

/** Ends a process and everything it started. */
function stop(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return
  spawnSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true })
}

/** Waits for a process to end, stopping it if it takes too long. Rejects if it couldn't start. */
function finish(child: ChildProcess, time?: number): Promise<{ code: number | null; output: string; errors: string }> {
  let output = ''
  let errors = ''
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => (output += chunk))
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => (errors += chunk))
  const timer = time === undefined ? undefined : setTimeout(() => stop(child), time)
  return new Promise((resolve, reject) => {
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, output, errors: errors.trim() })
    })
  })
}

/** The first of Anthropic's sign-in pages in what Claude Code printed. */
export function findSignInPage(output: string): string | undefined {
  // The space after a link shows that all of it has arrived.
  for (const [link] of stripVTControlCharacters(output).matchAll(/https:\/\/\S+(?=\s)/g)) {
    const page = link.replace(/[.,;:!?)>\]"']+$/, '')
    const url = URL.parse(page)
    if (url && !url.username && !url.password && /(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/.test(url.hostname)) {
      return page
    }
  }
  return undefined
}

/** Gets Claude Code installed and signed in. Claude Code keeps the login, so Lemonade never sees it. */
export function createSetup(openUrl: (url: string) => Promise<void>, start = startClaude) {
  /** The sign-in that's waiting on the browser, and the page it's waiting for. */
  let signingIn: { process: ChildProcessWithoutNullStreams; url?: string; codeSent?: boolean } | undefined

  function cancelSignIn(): void {
    if (signingIn) stop(signingIn.process)
    signingIn = undefined
  }

  /** Whether Claude Code says it's signed in, or null if it didn't say. */
  async function askSignedIn(claude: ChildProcess): Promise<boolean | null> {
    try {
      const { loggedIn } = JSON.parse((await finish(claude, ANSWER_TIME)).output)
      return typeof loggedIn === 'boolean' ? loggedIn : null
    } catch {
      return null
    }
  }

  return {
    async getClaudeStatus(): Promise<ClaudeStatus> {
      const claude = start(['auth', 'status', '--json'])
      if (!claude) return 'missing'
      // Not knowing shouldn't get in the way. If something's wrong, the next message says what.
      return (await askSignedIn(claude)) === false ? 'signedOut' : 'ready'
    },

    /** Resolves once signed in or cancelled, and rejects if it failed. */
    async signIn(): Promise<void> {
      cancelSignIn()
      const claude = start(['auth', 'login', '--claudeai'])
      if (!claude) throw new Error("Claude Code isn't installed.")
      const attempt: NonNullable<typeof signingIn> = { process: claude }
      signingIn = attempt

      let output = ''
      claude.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        if (attempt.url || signingIn !== attempt) return
        output += chunk
        attempt.url = findSignInPage(output)
        // If this fails, the user can still open it themselves.
        if (attempt.url) openUrl(attempt.url).catch(() => {})
      })
      // It can end just as a code is sent. Its exit already says what happened.
      claude.stdin.on('error', () => {})

      try {
        const { code, errors } = await finish(claude)
        if (signingIn !== attempt) return
        if (code !== 0) throw new Error(errors || "Claude Code couldn't sign in.")
        const status = start(['auth', 'status', '--json'])
        const signedIn = status && (await askSignedIn(status))
        if (signingIn === attempt && !signedIn) throw new Error("Claude Code still isn't signed in. Try again.")
      } finally {
        if (signingIn === attempt) signingIn = undefined
      }
    },

    /** For when the browser didn't open. This page ends by showing a code. */
    async openSignInPage(): Promise<void> {
      if (!signingIn?.url) throw new Error("The sign-in page isn't ready yet.")
      await openUrl(signingIn.url)
    },

    sendSignInCode(text: string): void {
      const code = text.trim()
      if (!code || code.length > 4096 || /\s/.test(code)) throw new Error('Copy the code from the sign-in page and paste it here.')
      if (!signingIn) throw new Error('That sign-in has ended. Start again.')
      if (signingIn.codeSent) throw new Error('A code was already sent.')
      signingIn.codeSent = true
      signingIn.process.stdin.write(`${code}\n`)
    },

    cancelSignIn,
  }
}

/** Runs Anthropic's own installer, which needs no admin rights. */
export function installClaude(): Promise<void> {
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://claude.ai/install.ps1 | iex']
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', args, { windowsHide: true }, (error, _stdout, stderr) => {
      if (!error && findClaude()) resolve()
      else reject(new Error(`Claude Code couldn't be installed. ${stderr.trim()}`.trim()))
    })
  })
}

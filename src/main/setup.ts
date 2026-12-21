import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'
import type { ClaudeAccount, SignInMethod } from '../shared.ts'
import { findClaude } from './claude.ts'

/** How long Claude Code gets to answer a question about itself. */
const ANSWER_TIME = 30_000
const INSTALL_TIME = 15 * 60_000

function startClaude(args: string[], inTerminal = false): ChildProcess | null {
  const claude = findClaude()
  if (claude && inTerminal) {
    // Only "start" opens a window. With "/wait", ending cmd.exe's process tree closes it too.
    const command = `"start "Sign in to Claude" /wait "${claude}" ${args.join(' ')}"`
    const options = { windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore' } as const
    return spawn('cmd.exe', ['/d', '/s', '/c', command], options)
  }
  // To Claude Code, this browser means none: it prints the sign-in page and leaves opening it to Lemonade.
  const env = { ...process.env, BROWSER: 'true' }
  return claude ? spawn(claude, args, { windowsHide: true, env }) : null
}

/** Ends a process and everything it started. */
function stop(child: ChildProcess): void {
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
function finish(child: ChildProcess, time?: number): Promise<Finished> {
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

/** What `claude auth status` says, as far as Lemonade uses it. */
interface AuthStatus {
  loggedIn?: boolean
  authMethod?: string
  email?: string
  subscriptionType?: string
}

function describePlan({ authMethod, subscriptionType }: AuthStatus): string | null {
  if (/api_?key/i.test(authMethod ?? '')) return 'API key'
  return subscriptionType ? `Claude ${subscriptionType[0]!.toUpperCase()}${subscriptionType.slice(1)}` : null
}

/** Gets Claude Code installed and signed in. Claude Code keeps the login, so Lemonade never sees it. */
export function createSetup(openUrl: (url: string) => Promise<void>, start = startClaude) {
  /** The sign-in that's waiting on the browser, and the page it's waiting for. */
  let signingIn: { process: ChildProcess; url?: string; codeSent?: boolean } | undefined

  function cancelSignIn(): void {
    if (signingIn) stop(signingIn.process)
    signingIn = undefined
  }

  /** Asks Claude Code about its login. Resolves to nothing known if it didn't say, and null if it's missing. */
  async function getStatus(): Promise<AuthStatus | null> {
    const claude = start(['auth', 'status', '--json'])
    if (!claude) return null
    try {
      const status: unknown = JSON.parse((await finish(claude, ANSWER_TIME)).output)
      return typeof status === 'object' && status !== null ? status : {}
    } catch {
      return {}
    }
  }

  return {
    async getClaude(): Promise<ClaudeAccount> {
      const status = await getStatus()
      if (!status) return { status: 'missing', email: null, plan: null }
      if (status.loggedIn === false) return { status: 'signedOut', email: null, plan: null }
      // Not knowing shouldn't get in the way. If something's wrong, the next message says what.
      return { status: 'ready', email: status.email ?? null, plan: describePlan(status) }
    },

    /** Resolves once signed in or cancelled, and rejects if it failed. */
    async signIn(method: SignInMethod, inTerminal: boolean): Promise<void> {
      cancelSignIn()
      const claude = start(['auth', 'login', `--${method}`], inTerminal)
      if (!claude) throw new Error("Claude Code isn't installed.")
      const attempt: NonNullable<typeof signingIn> = { process: claude }
      signingIn = attempt

      let output = ''
      claude.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
        if (attempt.url || signingIn !== attempt) return
        output += chunk
        attempt.url = findSignInPage(output)
        // If this fails, the user can still open it themselves.
        if (attempt.url) openUrl(attempt.url).catch(() => {})
      })
      // It can end just as a code is sent. Its exit already says what happened.
      claude.stdin?.on('error', () => {})

      try {
        const { code, errors } = await finish(claude)
        if (signingIn !== attempt) return
        if (code !== 0) throw new Error(errors || "Claude Code couldn't sign in.")
        const status = await getStatus()
        if (signingIn === attempt && !status?.loggedIn) throw new Error("Claude Code still isn't signed in. Try again.")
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
      signingIn.process.stdin?.write(`${code}\n`)
    },

    cancelSignIn,

    async signOut(): Promise<void> {
      const claude = start(['auth', 'logout'])
      if (!claude) throw new Error("Claude Code isn't installed.")
      const { code, errors } = await finish(claude, ANSWER_TIME)
      if (code !== 0) throw new Error(errors || "Claude Code couldn't sign out.")
      if ((await getStatus())?.loggedIn) {
        throw new Error('Claude Code is still signed in another way, such as an API key set on this PC.')
      }
    },
  }
}

/** Runs Anthropic's own installer, which needs no admin rights. */
function startInstaller(): ChildProcess {
  const script = 'irm https://claude.ai/install.ps1 | iex'
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script]
  return spawn('powershell.exe', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
}

export function createInstaller(
  start = startInstaller,
  startVersion = (): ChildProcess | null => startClaude(['--version']),
  time = INSTALL_TIME,
) {
  let installing: ChildProcess | undefined

  return {
    /** Resolves once installed or cancelled, and rejects if it failed. */
    async installClaude(): Promise<void> {
      if (installing) throw new Error('Claude Code is already being installed.')
      const installer = start()
      installing = installer
      try {
        const { code, errors, late } = await finish(installer, time)
        if (installing !== installer) return
        if (late) throw new Error('Installing Claude Code took too long, so it was stopped. Try again.')
        if (code !== 0) throw new Error(`Claude Code couldn't be installed. ${errors}`.trim())
        const claude = startVersion()
        if (!claude) throw new Error("The installer finished, but Claude Code isn't there.")
        const version = await finish(claude, ANSWER_TIME).catch(() => null)
        if (version?.code !== 0) throw new Error("Claude Code was installed, but it doesn't start.")
      } finally {
        if (installing === installer) installing = undefined
      }
    },

    cancelInstall(): void {
      if (installing) stop(installing)
      installing = undefined
    },
  }
}

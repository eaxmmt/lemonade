import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { text } from 'node:stream/consumers'
import type { ClaudeStatus } from '../shared.ts'
import { findClaude } from './claude.ts'

function startClaude(args: string[]): ChildProcessWithoutNullStreams | null {
  const claude = findClaude()
  return claude ? spawn(claude, args, { windowsHide: true }) : null
}

/** Gets Claude Code installed and signed in. Claude Code keeps the login, so Lemonade never sees it. */
export function createSetup(openUrl: (url: string) => unknown, start = startClaude) {
  /** The sign-in that's waiting on the browser, and the page it's waiting for. */
  let signingIn: { process: ChildProcessWithoutNullStreams; url?: string } | undefined

  function cancelSignIn(): void {
    signingIn?.process.kill()
    signingIn = undefined
  }

  return {
    async getClaudeStatus(): Promise<ClaudeStatus> {
      const claude = start(['auth', 'status', '--json'])
      if (!claude) return 'missing'
      claude.on('error', () => {})
      claude.stderr.resume()
      try {
        return JSON.parse(await text(claude.stdout)).loggedIn === false ? 'signedOut' : 'ready'
      } catch {
        // Not knowing shouldn't get in the way. If something's wrong, the next message says what.
        return 'ready'
      }
    },

    /** Resolves once signed in or cancelled, and rejects if it failed. */
    signIn(): Promise<void> {
      cancelSignIn()
      const claude = start(['auth', 'login', '--claudeai'])
      if (!claude) throw new Error("Claude Code isn't installed.")
      const attempt: NonNullable<typeof signingIn> = { process: claude }
      signingIn = attempt

      let output = ''
      let errors = ''
      claude.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        output += chunk
        // The space after it shows that all of it has arrived.
        attempt.url = /https:\/\/\S+(?=\s)/.exec(output)?.[0]
      })
      claude.stderr.setEncoding('utf8').on('data', (chunk: string) => (errors += chunk))
      // It can end just as a code is sent. Its exit already says what happened.
      claude.stdin.on('error', () => {})

      return new Promise((resolve, reject) => {
        claude.on('error', reject)
        claude.on('close', (code) => {
          const cancelled = signingIn !== attempt
          if (!cancelled) signingIn = undefined
          if (cancelled || code === 0) resolve()
          else reject(new Error(errors.trim() || "Claude Code couldn't sign in."))
        })
      })
    },

    /** For when the browser didn't open. This page ends by showing a code. */
    openSignInPage(): void {
      if (!signingIn?.url) throw new Error("The sign-in page isn't ready yet.")
      openUrl(signingIn.url)
    },

    sendSignInCode(code: string): void {
      if (!/^\S+#\S+$/.test(code.trim())) throw new Error('Copy the whole code, including the # in the middle.')
      signingIn?.process.stdin.write(`${code.trim()}\n`)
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

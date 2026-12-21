import type { ChildProcess } from 'node:child_process'
import type { Agent, AgentStatus, BrowserAgent, ClaudeAccount } from '../shared.ts'
import { AGENT_NAMES, findAgent, startAgent } from './agents.ts'
import { finish, stop } from './processes.ts'

const ANSWER_TIME = 30_000

const STATUS_ARGS: Record<BrowserAgent, string[]> = { codex: ['login', 'status'], antigravity: ['login', '--status'] }
const SIGN_IN_HOSTS: Record<BrowserAgent, RegExp> = { codex: /(^|\.)(openai|chatgpt)\.com$/, antigravity: /(^|\.)google\.com$/ }

type Login = Pick<AgentStatus, 'state' | 'account' | 'plan'>
type Finished = Pick<Awaited<ReturnType<typeof finish>>, 'code' | 'output' | 'errors'>

const UNKNOWN: Login = { state: 'unknown', account: null, plan: null }

export function readLogin(agent: BrowserAgent, { code, output, errors }: Finished): Login {
  if (agent === 'codex') {
    // It may warn about other things first.
    const method = /^Logged in using (.+?)(?: - .*)?\r?$/m.exec(errors)?.[1]
    if (method) return { state: 'signedIn', account: null, plan: method.replace(/^an /, '') }
    return /^Not logged in\r?$/m.test(errors) ? { ...UNKNOWN, state: 'signedOut' } : UNKNOWN
  }
  if (code === 1) return { ...UNKNOWN, state: 'signedOut' }
  if (code !== 0) return UNKNOWN
  return { state: 'signedIn', account: /^Signed in as (\S+)/m.exec(output)?.[1] ?? null, plan: 'Google account' }
}

/** The sign-in page of the agent's own maker, from what it printed. */
export function findLink(agent: BrowserAgent, output: string): string | undefined {
  // The space after a link shows that all of it has arrived.
  const links = [...output.matchAll(/https:\/\/\S+(?=\s)/g)].map(([link]) => link)
  return links.find((link) => {
    const url = URL.parse(link)
    return url && !url.username && !url.password && SIGN_IN_HOSTS[agent].test(url.hostname)
  })
}

/** Everyone's sign-ins. The agents keep them, so Lemonade never sees them. */
export function createAccounts(getClaude: () => Promise<ClaudeAccount>, openUrl: (url: string) => Promise<void>, start = startAgent) {
  const signingIn = new Map<BrowserAgent, { process: ChildProcess; link?: string }>()

  function cancelAgentSignIn(agent: BrowserAgent): void {
    const attempt = signingIn.get(agent)
    signingIn.delete(agent)
    if (attempt) stop(attempt.process)
  }

  /** Null if it didn't say. */
  async function ask(agent: Agent, args: string[]): Promise<Finished | null> {
    const process = start(agent, args)
    return process && finish(process, ANSWER_TIME).catch(() => null)
  }

  async function getLogin(agent: Agent): Promise<Login> {
    if (agent !== 'claude') {
      const status = await ask(agent, STATUS_ARGS[agent])
      return status ? readLogin(agent, status) : UNKNOWN
    }
    const { status, email, plan } = await getClaude()
    return { state: status === 'ready' ? 'signedIn' : status, account: email, plan }
  }

  async function getStatus(agent: Agent): Promise<Omit<AgentStatus, 'updateError'>> {
    const file = findAgent(agent) ?? null
    if (!file) return { agent, path: null, version: null, ...UNKNOWN, state: 'missing' }
    const [version, login] = await Promise.all([ask(agent, ['--version']), getLogin(agent)])
    return { agent, path: file, version: /\d+\.\d+\.\d+\S*/.exec(version?.output ?? '')?.[0] ?? null, ...login }
  }

  return {
    getAgents: () => Promise.all((Object.keys(AGENT_NAMES) as Agent[]).map(getStatus)),

    /** The agent opens the browser itself. Resolves once signed in or cancelled, and rejects if it failed. */
    async signInAgent(agent: BrowserAgent): Promise<void> {
      cancelAgentSignIn(agent)
      const process = start(agent, ['login'])
      if (!process) throw new Error(`${AGENT_NAMES[agent]} isn't installed.`)
      const attempt: { process: ChildProcess; link?: string } = { process }
      signingIn.set(agent, attempt)
      let printed = ''
      for (const stream of [process.stdout, process.stderr]) {
        stream?.setEncoding('utf8').on('data', (chunk: string) => {
          printed += chunk
          attempt.link ??= findLink(agent, printed)
        })
      }
      try {
        const { code, errors } = await finish(process)
        if (signingIn.get(agent) !== attempt) return
        if (code !== 0) throw new Error(errors.split('\n').at(-1) || `${AGENT_NAMES[agent]} couldn't sign in.`)
      } finally {
        if (signingIn.get(agent) === attempt) signingIn.delete(agent)
      }
    },

    /** For when the browser didn't open. */
    async openAgentSignInPage(agent: BrowserAgent): Promise<void> {
      const link = signingIn.get(agent)?.link
      if (!link) throw new Error("The sign-in page isn't ready yet.")
      await openUrl(link)
    },

    cancelAgentSignIn,

    async signOutAgent(agent: BrowserAgent): Promise<void> {
      const process = start(agent, ['logout'])
      if (!process) throw new Error(`${AGENT_NAMES[agent]} isn't installed.`)
      const { code, errors } = await finish(process, ANSWER_TIME)
      if (code !== 0) throw new Error(errors || `${AGENT_NAMES[agent]} couldn't sign out.`)
    },

    cancelAgentSignIns(): void {
      for (const agent of [...signingIn.keys()]) cancelAgentSignIn(agent)
    },
  }
}

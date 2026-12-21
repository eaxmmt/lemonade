import type { ChildProcess } from 'node:child_process'
import type { Agent } from '../shared.ts'
import { AGENT_NAMES, startAgent } from './agents.ts'
import { finish } from './processes.ts'

const UPDATE_TIME = 15 * 60_000
/** How often to look for an agent that's due. One that's working has to wait. */
const LOOK_EVERY = 10 * 60_000
const DUE_AFTER = 6 * 60 * 60_000

/** Keeps the agents up to date with their own `update` commands. `isBusy` says whether an agent is being used. */
export function createUpdater(isBusy: (agent: Agent) => boolean, start: (agent: Agent) => ChildProcess | null = (agent) => startAgent(agent, ['update'])) {
  const updating = new Map<Agent, Promise<void>>()
  const lastTried = new Map<Agent, number>()
  const errors = new Map<Agent, string>()

  async function update(agent: Agent): Promise<void> {
    try {
      const process = start(agent)
      // It isn't installed.
      if (!process) return void errors.delete(agent)
      // Nobody could answer a question.
      process.stdin?.on('error', () => {}).end()
      const { code, output, errors: printed, late } = await finish(process, UPDATE_TIME)
      if (late) throw new Error('It took too long.')
      if (code !== 0) throw new Error((printed || output).trim().split('\n').at(-1) || `It ended with code ${code}.`)
      errors.delete(agent)
    } catch (error) {
      errors.set(agent, error instanceof Error ? error.message : String(error))
    }
  }

  /** Updates every agent that's due, one after another. */
  async function look(): Promise<void> {
    for (const agent of Object.keys(AGENT_NAMES) as Agent[]) {
      if (updating.has(agent) || isBusy(agent) || Date.now() - (lastTried.get(agent) ?? -Infinity) < DUE_AFTER) continue
      lastTried.set(agent, Date.now())
      const done = update(agent)
      updating.set(agent, done)
      await done
      updating.delete(agent)
    }
  }

  let timer: NodeJS.Timeout | undefined

  return {
    look,

    start(): void {
      void look()
      timer = setInterval(() => void look(), LOOK_EVERY)
    },

    /** An update that's running is left to finish, because ending it could leave the agent broken. */
    stop: (): void => clearInterval(timer),

    /** Resolves once the agent isn't being updated, or the signal aborts. Its program may be missing until then. */
    async whenReady(agent: Agent, signal: AbortSignal): Promise<void> {
      const update = updating.get(agent)
      if (!update || signal.aborted) return
      const aborted = Promise.withResolvers<void>()
      const onAbort = () => aborted.resolve()
      signal.addEventListener('abort', onAbort, { once: true })
      await Promise.race([update, aborted.promise])
      signal.removeEventListener('abort', onAbort)
    },

    /** Why the agent's last update failed, or null if it didn't. */
    getError: (agent: Agent): string | null => errors.get(agent) ?? null,
  }
}

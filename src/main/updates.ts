import type { ChildProcess } from 'node:child_process'
import type { Agent, AgentUpdate } from '../shared.ts'
import { AGENT_NAMES, getVersion, startAgent } from './agents.ts'
import { finish } from './processes.ts'
import { getLatestVersion, isNewer } from './releases.ts'

const UPDATE_TIME = 15 * 60_000
const LOOK_EVERY = 60 * 60_000

interface Sources {
  /** Starts an agent's own updater. Null if the agent isn't installed. */
  start: (agent: Agent) => ChildProcess | null
  /** The installed version, or null if there's none. */
  getVersion: (agent: Agent) => Promise<string | null>
  getLatestVersion: (agent: Agent) => Promise<string>
}

const SOURCES: Sources = { start: (agent) => startAgent(agent, ['update']), getVersion, getLatestVersion }

/**
 * Looks for new versions of the agents, and installs them with their own `update` commands once the user asks.
 * `isBusy` says whether an agent is being used, and `onChange` runs when `getUpdates` has something new.
 */
export function createUpdater(isBusy: (agent: Agent) => boolean, onChange: () => void, sources = SOURCES) {
  const updates = new Map<Agent, AgentUpdate>()
  const running = new Map<Agent, Promise<void>>()

  async function lookAt(agent: Agent): Promise<void> {
    // Offline, what was found before still counts.
    const latest = await sources.getLatestVersion(agent).catch(() => null)
    if (latest === null || running.has(agent)) return
    const installed = await sources.getVersion(agent)
    if (running.has(agent)) return
    const known = updates.get(agent)
    if (installed === null || !isNewer(latest, installed)) {
      if (updates.delete(agent)) onChange()
    } else if (known?.version !== latest) {
      updates.set(agent, { agent, version: latest, updating: false, error: null })
      onChange()
    }
  }

  async function install(update: AgentUpdate): Promise<void> {
    const { agent, version } = update
    updates.set(agent, { ...update, updating: true, error: null })
    onChange()
    try {
      const process = sources.start(agent)
      if (process) {
        // Nobody could answer a question.
        process.stdin?.on('error', () => {}).end()
        const { code, output, errors, late } = await finish(process, UPDATE_TIME)
        if (late) throw new Error('It took too long.')
        if (code !== 0) throw new Error((errors || output).trim().split('\n').at(-1) || `It ended with code ${code}.`)
        const installed = await sources.getVersion(agent)
        if (installed !== null && isNewer(version, installed)) throw new Error(`It's still version ${installed}.`)
      }
      updates.delete(agent)
    } catch (error) {
      updates.set(agent, { ...update, updating: false, error: error instanceof Error ? error.message : String(error) })
    }
  }

  const look = async (): Promise<void> => void (await Promise.all((Object.keys(AGENT_NAMES) as Agent[]).map(lookAt)))
  let timer: NodeJS.Timeout | undefined

  return {
    look,

    start(): void {
      void look()
      timer = setInterval(() => void look(), LOOK_EVERY)
    },

    /** An update that's running is left to finish, because ending it could leave the agent broken. */
    stop: (): void => clearInterval(timer),

    getUpdates: (): AgentUpdate[] => [...updates.values()],

    /** Installs every update that was found, except for agents that are being used. */
    async updateAgents(): Promise<void> {
      const ready = [...updates.values()].filter(({ agent }) => !running.has(agent) && !isBusy(agent))
      await Promise.all(
        ready.map(async (update) => {
          const done = install(update)
          running.set(update.agent, done)
          await done
          running.delete(update.agent)
          onChange()
        }),
      )
    },

    /** Resolves once the agent isn't being updated, or the signal aborts. Its program may be missing until then. */
    async whenReady(agent: Agent, signal: AbortSignal): Promise<void> {
      const update = running.get(agent)
      if (!update || signal.aborted) return
      const aborted = Promise.withResolvers<void>()
      const onAbort = () => aborted.resolve()
      signal.addEventListener('abort', onAbort, { once: true })
      await Promise.race([update, aborted.promise])
      signal.removeEventListener('abort', onAbort)
    },
  }
}

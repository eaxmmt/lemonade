import type { AgentUpdate, State } from '../shared.ts'
import { Icon } from './icons.tsx'
import { PROVIDERS } from './models.ts'

interface Props {
  state: State
  run: (change: () => Promise<unknown>) => Promise<boolean>
}

const describe = (updates: AgentUpdate[]) => (updates.length === 1 ? PROVIDERS[updates[0]!.agent] : `${updates.length} agents`)

/** Shown once an agent has a new version, to install it. Agents that are working are left for later. */
export function UpdateButton({ state, run }: Props) {
  const { updates, threads, working } = state
  if (updates.length === 0) return null

  const updating = updates.filter((update) => update.updating)
  const waiting = updates.filter((update) => !update.updating)
  const failed = waiting.filter(({ error }) => error !== null)
  const isBusy = ({ agent }: AgentUpdate) => threads.some(({ id, cli }) => cli === agent && id in working)
  const label = updating.length > 0 ? `Updating ${describe(updating)}…` : failed.length > 0 ? `Retry ${describe(failed)} update` : `Update ${describe(waiting)}`
  const lines = updates.map((update) => {
    const name = `${PROVIDERS[update.agent]} ${update.version}`
    if (update.updating) return `${name} is being installed.`
    if (isBusy(update)) return `${name} is out. It can be installed once no thread is using it.`
    return update.error === null ? `${name} is out.` : `${name} couldn't be installed. ${update.error}`
  })

  return (
    <button
      className={`text-button update-button${updating.length === 0 && failed.length > 0 ? ' failed' : ''}`}
      title={lines.join('\n')}
      disabled={updating.length > 0 || waiting.every(isBusy)}
      onClick={() => run(window.lemonade.updateAgents)}
    >
      <Icon name="download" />
      <span className="truncate">{label}</span>
    </button>
  )
}

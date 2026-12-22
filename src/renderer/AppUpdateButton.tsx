import type { AppUpdate, State } from '../shared.ts'
import { Icon } from './icons.tsx'

interface Props {
  state: State
  run: (change: () => Promise<unknown>) => Promise<boolean>
}

function describe({ stage, percent, error }: AppUpdate): string {
  if (stage === 'downloading') return `Downloading Lemonade… ${percent}%`
  if (stage === 'ready') return 'Restart to update Lemonade'
  return error === null ? 'Update Lemonade' : 'Retry Lemonade update'
}

/** Shown once Lemonade has a new version: first to download it, then to restart into it. */
export function AppUpdateButton({ state, run }: Props) {
  const { appUpdate: update, updates, working } = state
  if (!update) return null

  const busy = update.stage === 'ready' && (Object.keys(working).length > 0 || updates.some(({ updating }) => updating))
  const lines = [`Lemonade ${update.version} is ${update.stage === 'ready' ? 'ready to install' : 'out'}.`]
  if (update.error !== null) lines.push(`It couldn't be ${update.stage === 'ready' ? 'installed' : 'downloaded'}. ${update.error}`)
  if (busy) lines.push('Lemonade can restart once no thread is working and no agent is being updated.')

  return (
    <button
      className={`text-button app-update-button${update.error === null ? '' : ' failed'}`}
      title={lines.join('\n')}
      disabled={update.stage === 'downloading' || busy}
      onClick={() => run(window.lemonade.updateApp)}
    >
      <Icon name="download" />
      <span className="truncate">{describe(update)}</span>
    </button>
  )
}

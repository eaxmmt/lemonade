import type { ReactNode } from 'react'
import type { Cli, Thread } from '../shared.ts'
import { Icon, ProviderIcon } from './icons.tsx'
import { PROVIDERS } from './models.ts'

interface Props {
  from: Cli
  to: Cli
  /** The other thread it came from, if it wasn't this one. */
  thread?: Thread | undefined
  /** The other thread's agent gave it a task, without the conversation. */
  delegated?: boolean
  onSelect: (threadId: string) => void
}

/** Marks where an agent got the conversation so far, or a task, from another agent or thread. */
export function Handoff({ from, to, thread, delegated = false, onSelect }: Props) {
  const name = delegated ? 'Delegated task' : 'Context handoff'
  return (
    <div className="handoff" role="note" aria-label={name}>
      <p>
        <Icon name="handOff" /> {name}
      </p>
      <p>
        {thread ? (
          <button title={`Open ${thread.title}`} onClick={() => onSelect(thread.id)}>
            <Agent cli={from}>{thread.title}</Agent>
          </button>
        ) : (
          <Agent cli={from}>{PROVIDERS[from]}</Agent>
        )}
        <span aria-label="to">→</span>
        <Agent cli={to}>{PROVIDERS[to]}</Agent>
      </p>
    </div>
  )
}

function Agent({ cli, children }: { cli: Cli; children: ReactNode }) {
  return (
    <span className="handoff-agent">
      <ProviderIcon provider={cli} />
      <span className="truncate">{children}</span>
    </span>
  )
}

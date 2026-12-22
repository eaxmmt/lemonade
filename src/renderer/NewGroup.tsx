import { useState, type SubmitEvent } from 'react'
import { findByFolder, type Group } from '../shared.ts'
import { Icon } from './icons.tsx'

interface Props {
  groups: Group[]
  run: (change: () => Promise<unknown>) => Promise<boolean>
  onNewThread: (getGroupId: () => Promise<string>) => Promise<boolean>
  onClose: () => void
}

/** Adds a group for a folder, a new one unless one is picked, with its first thread, because empty ones aren't listed. A folder that has a group gets a new thread in it instead. */
export function NewGroup({ groups, run, onNewThread, onClose }: Props) {
  const [name, setName] = useState('')
  const [folder, setFolder] = useState<string | null>(null)
  const existing = folder === null ? undefined : findByFolder(groups, folder)

  async function choose(): Promise<void> {
    await run(async () => {
      const chosen = await window.lemonade.chooseFolder()
      if (!chosen) return
      setFolder(chosen)
      if (findByFolder(groups, chosen)) return
      setName((name) => name || (chosen.split(/[\\/]/).filter(Boolean).pop() ?? ''))
    })
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (await onNewThread(() => window.lemonade.createGroup(existing?.name ?? name, folder))) onClose()
  }

  return (
    <form className="new-group" onSubmit={submit} onKeyDown={(event) => event.key === 'Escape' && onClose()}>
      <input
        autoFocus
        aria-label="Group name"
        placeholder="Place or project name"
        value={existing?.name ?? name}
        disabled={existing !== undefined}
        title={existing && 'This folder already has a group'}
        onChange={(event) => setName(event.target.value)}
      />
      <button type="button" className="folder-button" title={folder ?? 'Without one, the group gets a new folder'} onClick={choose}>
        <Icon name="folder" />
        <span className="truncate">{folder ?? 'Open a folder (optional)'}</span>
      </button>
      <div className="form-actions">
        <button type="button" className="text-button" onClick={onClose}>
          Cancel
        </button>
        <button className="primary" disabled={!existing && !name.trim()}>
          {existing ? 'New thread' : 'Add group'}
        </button>
      </div>
    </form>
  )
}

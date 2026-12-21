import { useState, type SubmitEvent } from 'react'
import { Icon } from './icons.tsx'

interface Props {
  run: (change: () => Promise<unknown>) => Promise<boolean>
  onClose: () => void
}

export function NewGroup({ run, onClose }: Props) {
  const [name, setName] = useState('')
  const [folder, setFolder] = useState<string | null>(null)

  async function choose(): Promise<void> {
    await run(async () => {
      const chosen = await window.lemonade.chooseFolder()
      if (!chosen) return
      setFolder(chosen)
      setName((name) => name || (chosen.split(/[\\/]/).filter(Boolean).pop() ?? ''))
    })
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (await run(() => window.lemonade.createGroup(name, folder))) onClose()
  }

  return (
    <form className="new-group" onSubmit={submit} onKeyDown={(event) => event.key === 'Escape' && onClose()}>
      <input
        autoFocus
        aria-label="Group name"
        placeholder="Place or project name"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <button type="button" className="folder-button" title={folder ?? undefined} onClick={choose}>
        <Icon name="folder" />
        <span className="truncate">{folder ?? 'Documents\\Lemonade (default)'}</span>
      </button>
      <div className="form-actions">
        <button type="button" className="text-button" onClick={onClose}>
          Cancel
        </button>
        <button className="primary" disabled={!name.trim()}>
          Add group
        </button>
      </div>
    </form>
  )
}

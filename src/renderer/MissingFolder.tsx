import { useEffect, useState } from 'react'
import type { Group } from '../shared.ts'

interface Props {
  group: Group
  run: (change: () => Promise<unknown>) => Promise<boolean>
}

/** Says when the group's folder is gone, and lets the user pick where it is now. Shows nothing otherwise. */
export function MissingFolder({ group: { id, folder }, run }: Props) {
  const [missing, setMissing] = useState(false)

  // It could be moved, or put back, while the user is in another app.
  useEffect(() => {
    let closed = false
    const look = async () => {
      // Not worth an error. Sending a message says it too.
      const found = await window.lemonade.isFolder(folder).catch(() => true)
      if (!closed) setMissing(!found)
    }
    void look()
    window.addEventListener('focus', look)
    return () => {
      closed = true
      window.removeEventListener('focus', look)
    }
  }, [folder])

  async function choose(): Promise<void> {
    await run(async () => {
      const chosen = await window.lemonade.chooseFolder()
      if (chosen) await window.lemonade.setFolder(id, chosen)
    })
  }

  if (!missing) return null
  return (
    <section className="approval" role="alert" aria-label="Folder missing">
      <p>This group's folder is missing</p>
      <pre tabIndex={0}>{folder}</pre>
      <p className="muted">If you moved or renamed it, choose where it is now. Its threads carry on there.</p>
      <div className="form-actions">
        <button className="primary" onClick={choose}>
          Choose folder
        </button>
      </div>
    </section>
  )
}

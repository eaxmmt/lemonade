import { useEffect, useState } from 'react'

/** The branch that's checked out in a folder. Agents and other apps can switch it, so it looks again after each turn and on coming back. */
export function useBranch(folder: string, working: boolean): string | null {
  const [branch, setBranch] = useState<string | null>(null)
  useEffect(() => {
    let closed = false
    const load = async () => {
      // Not worth an error. It's only shown.
      const found = await window.lemonade.getBranch(folder).catch(() => null)
      if (!closed) setBranch(found)
    }
    void load()
    window.addEventListener('focus', load)
    return () => {
      closed = true
      window.removeEventListener('focus', load)
    }
  }, [folder, working])
  return branch
}

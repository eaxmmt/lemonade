import { useEffect, useState } from 'react'

export function useBranch(folder: string, working: boolean) {
  const [branch, setBranch] = useState<string | null>(null)

  // Agents and other apps can switch branches, so look again after each turn and on coming back.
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

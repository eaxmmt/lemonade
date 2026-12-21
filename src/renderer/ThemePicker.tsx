import { useEffect, useState } from 'react'
import type { Theme } from '../shared.ts'

const THEMES: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' }

export function ThemePicker({ run }: { run: (change: () => Promise<unknown>) => Promise<boolean> }) {
  const [theme, setTheme] = useState<Theme>()
  useEffect(() => void run(async () => setTheme(await window.lemonade.getTheme())), [run])

  function pick(next: Theme): void {
    void run(async () => {
      await window.lemonade.setTheme(next)
      setTheme(next)
    })
  }

  return (
    <div className="tool provider-row">
      <div>
        <p>Theme</p>
        <p className="muted">System follows Windows.</p>
      </div>
      <div className="tabs" role="group" aria-label="Theme">
        {(Object.keys(THEMES) as Theme[]).map((id) => (
          <button key={id} aria-pressed={id === theme} onClick={() => pick(id)}>
            {THEMES[id]}
          </button>
        ))}
      </div>
    </div>
  )
}

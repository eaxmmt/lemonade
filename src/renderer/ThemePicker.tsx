import { useEffect, useState } from 'react'
import type { Theme } from '../shared.ts'
import { Segmented } from './Segmented.tsx'

type Palette = 'default' | 'citrus'
const PALETTE_KEY = 'palette'

function savedPalette(): Palette {
  return localStorage.getItem(PALETTE_KEY) === 'citrus' ? 'citrus' : 'default'
}

export function restorePalette(): void {
  document.documentElement.dataset.palette = savedPalette()
}

export function ThemePicker({ run }: { run: (change: () => Promise<unknown>) => Promise<boolean> }) {
  const [palette, setPalette] = useState(savedPalette)
  const [theme, setTheme] = useState<Theme>()
  useEffect(() => void run(async () => setTheme(await window.lemonade.getTheme())), [run])

  function pickPalette(next: Palette): void {
    localStorage.setItem(PALETTE_KEY, next)
    document.documentElement.dataset.palette = next
    setPalette(next)
  }

  function pick(next: Theme): void {
    void run(async () => {
      await window.lemonade.setTheme(next)
      setTheme(next)
    })
  }

  return (
    <>
      <div className="tool provider-row">
        <p>Theme</p>
        <Segmented<Palette>
          label="Theme"
          value={palette}
          options={[['default', 'Default'], ['citrus', 'Citrus']]}
          onChange={pickPalette}
        />
      </div>
      <div className="tool provider-row">
        <div>
          <p>Color mode</p>
          <p className="muted">System follows Windows.</p>
        </div>
        <Segmented<Theme>
          label="Color mode"
          value={theme}
          options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]}
          onChange={pick}
        />
      </div>
    </>
  )
}

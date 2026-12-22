import { useEffect, useState } from 'react'
import type { Palette, Theme } from '../shared.ts'
import { Segmented } from './Segmented.tsx'

const PALETTE_KEY = 'palette'
const PALETTES: [Palette, string][] = [
  ['default', 'Default'],
  ['citrus', 'Citrus'],
  ['shade', 'Shade'],
  ['glade', 'Glade'],
  ['purple', 'Purple'],
]

function savedPalette(): Palette {
  const saved = localStorage.getItem(PALETTE_KEY)
  return PALETTES.find(([id]) => id === saved)?.[0] ?? 'default'
}

export function restorePalette(): void {
  showPalette(savedPalette())
}

function showPalette(palette: Palette): void {
  document.documentElement.dataset.palette = palette
  // Only the window's buttons would keep their old color without it.
  window.lemonade.setPalette(palette).catch(() => {})
}

export function ThemePicker({ run }: { run: (change: () => Promise<unknown>) => Promise<boolean> }) {
  const [palette, setPalette] = useState(savedPalette)
  const [theme, setTheme] = useState<Theme>()
  useEffect(() => void run(async () => setTheme(await window.lemonade.getTheme())), [run])

  function pickPalette(next: Palette): void {
    localStorage.setItem(PALETTE_KEY, next)
    showPalette(next)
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
          options={PALETTES}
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

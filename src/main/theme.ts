import { nativeTheme, type BrowserWindow } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import type { Theme } from '../shared.ts'

/** The canvas and the Windows buttons on it, the same as in app.css. */
const COLORS = {
  dark: { color: '#0B0C0E', symbolColor: '#B2B8C6' },
  light: { color: '#FFFFFF', symbolColor: '#4F5561' },
}

export function windowColors() {
  return COLORS[nativeTheme.shouldUseDarkColors ? 'dark' : 'light']
}

/** Keeps the theme in a file, so the window opens in the right color. The page follows through CSS. */
export function createTheme(file: string, getWindow: () => BrowserWindow | undefined) {
  nativeTheme.themeSource = read(file)
  // Windows can change its own theme at any time too.
  nativeTheme.on('updated', () => {
    const win = getWindow()
    win?.setBackgroundColor(windowColors().color)
    win?.setTitleBarOverlay(windowColors())
  })
  return {
    getTheme: (): Theme => nativeTheme.themeSource,
    setTheme(theme: Theme): void {
      nativeTheme.themeSource = theme
      writeFileSync(file, theme)
    },
  }
}

function read(file: string): Theme {
  try {
    const saved = readFileSync(file, 'utf8')
    if (saved === 'light' || saved === 'system') return saved
  } catch {
    // Nothing was picked yet.
  }
  return 'dark'
}

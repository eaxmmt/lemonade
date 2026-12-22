import { BrowserWindow, nativeTheme } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import type { Theme } from '../shared.ts'

/** The canvas, which shows until the page does, and the Windows buttons. They're the same as in app.css. */
const COLORS = {
  dark: { canvas: '#1F1A24', buttons: '#E7D0DD' },
  light: { canvas: '#FCF7FC', buttons: '#6E2355' },
}

/** What a window looks like around its page. The buttons have no background, because what's under them changes. */
export function windowLook() {
  const { canvas, buttons } = COLORS[nativeTheme.shouldUseDarkColors ? 'dark' : 'light']
  return { backgroundColor: canvas, titleBarOverlay: { color: '#00000000', symbolColor: buttons } }
}

/** Keeps the theme in a file, so the windows open in the right color. The pages follow through CSS. */
export function createTheme(file: string) {
  nativeTheme.themeSource = read(file)
  // Windows can change its own theme at any time too.
  nativeTheme.on('updated', () => {
    for (const win of BrowserWindow.getAllWindows()) {
      const { backgroundColor, titleBarOverlay } = windowLook()
      win.setBackgroundColor(backgroundColor)
      win.setTitleBarOverlay(titleBarOverlay)
    }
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

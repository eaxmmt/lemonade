import { BrowserWindow, nativeTheme } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import type { Palette, Theme } from '../shared.ts'

/** The canvas, which shows until the page does, and the Windows buttons. They're the same as in app.css. */
const COLORS: Record<Palette, Record<'light' | 'dark', { canvas: string; buttons: string }>> = {
  default: { light: { canvas: '#FCF7FC', buttons: '#6E2355' }, dark: { canvas: '#1F1A24', buttons: '#E7D0DD' } },
  citrus: { light: { canvas: '#FFFFFF', buttons: '#4F5561' }, dark: { canvas: '#0B0C0E', buttons: '#B2B8C6' } },
  shade: { light: { canvas: '#FFFFFF', buttons: '#454C54' }, dark: { canvas: '#0D1117', buttons: '#C4CCD5' } },
  glade: { light: { canvas: '#F7FBF7', buttons: '#2F4F3B' }, dark: { canvas: '#101914', buttons: '#C3D7CA' } },
  purple: { light: { canvas: '#FAF8FF', buttons: '#463273' }, dark: { canvas: '#17122B', buttons: '#D3C9F2' } },
}
let palette: Palette = 'default'

/** What a window looks like around its page. The buttons have no background, because what's under them changes. */
export function windowLook() {
  const { canvas, buttons } = COLORS[palette][nativeTheme.shouldUseDarkColors ? 'dark' : 'light']
  return { backgroundColor: canvas, titleBarOverlay: { color: '#00000000', symbolColor: buttons } }
}

/** Keeps the theme and palette in files, so the windows open in the right color. The pages follow through CSS. */
export function createTheme(file: string, paletteFile: string) {
  palette = readPalette(paletteFile)
  nativeTheme.themeSource = read(file)
  function recolor(): void {
    for (const win of BrowserWindow.getAllWindows()) {
      const { backgroundColor, titleBarOverlay } = windowLook()
      win.setBackgroundColor(backgroundColor)
      win.setTitleBarOverlay(titleBarOverlay)
    }
  }
  // Windows can change its own theme at any time too.
  nativeTheme.on('updated', recolor)
  return {
    getTheme: (): Theme => nativeTheme.themeSource,
    setTheme(theme: Theme): void {
      nativeTheme.themeSource = theme
      writeFileSync(file, theme)
    },
    setPalette(next: Palette): void {
      if (next === palette || !Object.hasOwn(COLORS, next)) return
      palette = next
      recolor()
      writeFileSync(paletteFile, next)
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

function readPalette(file: string): Palette {
  try {
    const saved = readFileSync(file, 'utf8')
    if (Object.hasOwn(COLORS, saved)) return saved as Palette
  } catch {
    // Nothing was picked yet.
  }
  return 'default'
}

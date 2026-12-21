import { BrowserWindow } from 'electron'
import { zoomFor } from './zoomKeys.ts'

/** The height of the page's title bar, without its border. */
export const TITLEBAR = 43

/** Lets Ctrl with +, - or 0 zoom a window's page. Every window shows the same page, and Electron zooms and remembers them together. */
export function addZoom(win: BrowserWindow): void {
  win.webContents.on('before-input-event', (event, input) => {
    const level = zoomFor(input, win.webContents.getZoomLevel())
    if (level === null) return
    // The menu has its own zoom, which would run too.
    event.preventDefault()
    win.webContents.setZoomLevel(level)
    BrowserWindow.getAllWindows().forEach(fitButtons)
  })
  win.webContents.on('did-finish-load', () => fitButtons(win))
}

/** Keeps the Windows buttons as tall as the page's title bar. */
function fitButtons(win: BrowserWindow): void {
  win.setTitleBarOverlay({ height: Math.round(TITLEBAR * win.webContents.getZoomFactor()) })
}

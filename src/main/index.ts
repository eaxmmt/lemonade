import { app, BrowserWindow, dialog, shell } from 'electron'
import path from 'node:path'

// The original Lemonade already uses %APPDATA%\lemonade.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', path.join(app.getPath('appData'), 'lemonade-test'))
}

let win: BrowserWindow | undefined

function createWindow(): void {
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 720,
    minHeight: 480,
    show: false,
    backgroundColor: '#0B0C0E',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0B0C0E', symbolColor: '#B2B8C6', height: 43 },
    webPreferences: { preload: path.join(import.meta.dirname, '../preload/index.cjs'), sandbox: true },
  })
  win.once('ready-to-show', () => win?.show())
  win.on('closed', () => (win = undefined))

  // The window only ever shows Lemonade. Web links open in the browser.
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) void win.loadURL(devUrl)
  else void win.loadFile(path.join(import.meta.dirname, '../renderer/index.html'))
}

function start(): void {
  createWindow()
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(start).catch((error: unknown) => {
    dialog.showErrorBox("Lemonade couldn't start", String(error))
    app.quit()
  })
} else {
  app.quit()
}

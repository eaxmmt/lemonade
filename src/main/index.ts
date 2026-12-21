import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { runTurn } from './claude.ts'
import { openDb } from './db.ts'
import { getBranch } from './git.ts'
import { createInstaller, createSetup } from './setup.ts'
import { createTurns } from './turns.ts'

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

async function chooseFolder(): Promise<string | null> {
  if (!win) return null
  const { filePaths } = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
  return filePaths[0] ?? null
}

function start(): void {
  mkdirSync(app.getPath('userData'), { recursive: true })
  // Not Documents: OneDrive often syncs it, and can lock files while agents work.
  const db = openDb(
    path.join(app.getPath('userData'), 'lemonade.db'),
    path.join(app.getPath('home'), 'Lemonade'),
  )
  app.on('will-quit', db.close)
  const setup = createSetup((url) => shell.openExternal(url))
  app.on('will-quit', setup.cancelSignIn)
  const installer = createInstaller()
  app.on('will-quit', installer.cancelInstall)
  const turns = createTurns(db, runTurn, (event) => win?.webContents.send('turn', event))
  function signOut(): Promise<void> {
    if (Object.keys(turns.getState().working).length > 0) throw new Error('Stop the working threads before signing out.')
    return setup.signOut()
  }

  const calls = { ...db, ...turns, ...setup, ...installer, signOut, chooseFolder, getBranch }
  for (const [name, call] of Object.entries(calls)) {
    ipcMain.handle(name, (_event, ...args) => (call as (...args: unknown[]) => unknown)(...args))
  }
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

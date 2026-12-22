import { createVault } from './vault.ts'
import { app, BrowserWindow, type BrowserWindowConstructorOptions, desktopCapturer, screen, dialog, ipcMain, Menu, nativeImage, Notification, session, shell, Tray } from 'electron'
import { autoUpdater } from 'electron-updater'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { isBigNews, type Api, type BrowserAgent, type State, type TurnEvent, type UsageReport } from '../shared.ts'
import blenderAddon from '../../resources/blender/lemonade_blender.py?raw'
import iconFile from '../../resources/icon.png?asset'
import blenderModels from '../../resources/skills/blender-models.md?raw'
import robloxBuilding from '../../resources/skills/roblox-building.md?raw'
import robloxScripts from '../../resources/skills/roblox-scripts.md?raw'
import { createAccounts } from './accounts.ts'
import { AGENT_NAMES } from './agents.ts'
import { createAppUpdater } from './appUpdate.ts'
import { createBlenderSetup } from './blender.ts'
import { linkBlender } from './blenderLink.ts'
import { runTurn, type Turn } from './claude.ts'
import { runAntigravityTurn } from './antigravityTurn.ts'
import { runCodexTurn } from './codex.ts'
import { openDb } from './db.ts'
import { getAgentDetails, redeemReset } from './details.ts'
import { openFile } from './files.ts'
import { getBranch } from './git.ts'
import { isFolder } from './paths.ts'
import { createInstaller, createSetup } from './setup.ts'
import { createSkills } from './skills.ts'
import { watchPlaces } from './studio.ts'
import { createTheme, windowLook } from './theme.ts'
import { createTurns } from './turns.ts'
import { createUpdater } from './updates.ts'
import { addZoom, TITLEBAR } from './zoom.ts'
import createReportWorker from './report.worker.ts?nodeWorker'

/** What the window can ask for. An answer may come at once here, but always takes a moment to reach the window. */
type Calls = {
  [Name in Exclude<keyof Api, `on${string}`>]: (...args: Parameters<Api[Name]>) => ReturnType<Api[Name]> | Awaited<ReturnType<Api[Name]>>
}

let win: BrowserWindow | undefined
let usageWin: BrowserWindow | undefined
// Windows removes the icon if this is garbage collected.
let tray: Tray | undefined

/** Opens a window with Lemonade's page. `query` says what the page shows. */
function openWindow(options: BrowserWindowConstructorOptions, query = ''): BrowserWindow {
  const { backgroundColor, titleBarOverlay } = windowLook()
  const opened = new BrowserWindow({
    ...options,
    show: false,
    icon: iconFile,
    backgroundColor,
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...titleBarOverlay, height: TITLEBAR },
    webPreferences: { preload: path.join(import.meta.dirname, '../preload/index.cjs'), sandbox: true },
  })
  opened.once('ready-to-show', () => opened.show())
  addZoom(opened)

  // A window only ever shows Lemonade. Web links open in the browser.
  opened.webContents.on('will-navigate', (event) => event.preventDefault())
  opened.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) void opened.loadURL(new URL(query, devUrl).href)
  else void opened.loadFile(path.join(import.meta.dirname, '../renderer/index.html'), { search: query })
  return opened
}

function createWindow(): void {
  win = openWindow({ width: 1200, height: 800, minWidth: 720, minHeight: 480 })
  win.on('closed', () => (win = undefined))
}

/** Opens the usage over the main window, or brings it to the front. */
function openUsage(): void {
  if (usageWin) return usageWin.focus()
  if (!win) return
  const { x, y, width, height } = screen.getDisplayMatching(win.getBounds()).workArea
  const size = { width: Math.min(660, width), height: Math.min(760, height) }
  usageWin = openWindow(
    {
      ...size,
      x: Math.round(x + (width - size.width) / 2),
      y: Math.round(y + (height - size.height) / 2),
      minWidth: 360,
      minHeight: 320,
      // It stays over the main window, and is minimized and closed with it.
      parent: win,
      minimizable: false,
      maximizable: false,
    },
    '?usage',
  )
  usageWin.on('closed', () => (usageWin = undefined))
}

async function captureScreen() {
  const window = win
  if (!window?.isVisible()) throw new Error('Open Lemonade to capture the screen.')
  const display = screen.getDisplayMatching(window.getBounds())
  const { width, height } = display.size
  const usage = usageWin
  usage?.hide()
  window.hide()
  try {
    // Give the desktop compositor time to remove our window.
    await new Promise(resolve => setTimeout(resolve, 300))
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.round(width * display.scaleFactor),
        height: Math.round(height * display.scaleFactor),
      },
    })
    const source = sources.find(item => item.display_id === String(display.id))
      ?? (sources.length === 1 && screen.getAllDisplays().length === 1 ? sources[0] : undefined)
    if (!source || source.thumbnail.isEmpty()) throw new Error('Cannot capture this display. Check screen recording permissions.')
    return source.thumbnail.toPNG()
  } finally {
    if (!window.isDestroyed()) window.show()
    if (usage && !usage.isDestroyed()) usage.showInactive()
  }
}

function showWindow(): void {
  if (win?.isMinimized()) win.restore()
  win?.show()
  win?.focus()
}

/** The notification of each thread that needs an answer, or null if you were looking when it asked. */
const alerts = new Map<string, Notification | null>()

/** Notifies once for each thread that starts needing an answer while you're not in Lemonade. */
function alertNeedsYou({ threads, needsYou }: Pick<State, 'threads' | 'needsYou'>): void {
  for (const [threadId, alert] of alerts) {
    if (needsYou.includes(threadId)) continue
    alert?.close()
    alerts.delete(threadId)
  }
  for (const threadId of needsYou) {
    if (alerts.has(threadId)) continue
    if (BrowserWindow.getFocusedWindow()) {
      alerts.set(threadId, null)
      continue
    }
    const { title, cli } = threads.find((thread) => thread.id === threadId)!
    const alert = new Notification({ title: `${title} needs you`, body: `${AGENT_NAMES[cli]} is waiting for your approval.`, icon: iconFile })
    alert.on('click', () => {
      showWindow()
      win?.webContents.send('openThread', threadId)
    })
    alerts.set(threadId, alert)
    alert.show()
  }
}

/** Starts in `defaultPath`. Windows would start in Documents, which is often in OneDrive. */
async function chooseFolder(defaultPath: string): Promise<string | null> {
  if (!win) return null
  mkdirSync(defaultPath, { recursive: true })
  const { filePaths } = await dialog.showOpenDialog(win, { defaultPath, properties: ['openDirectory'] })
  return filePaths[0] ?? null
}

/** Reads the agents' logs outside the main process, which would freeze the window. */
function getUsage(days: number[]): Promise<UsageReport> {
  return new Promise((resolve, reject) => {
    const worker = createReportWorker({ workerData: days })
    worker.once('message', resolve).once('error', reject)
    worker.once('exit', () => reject(new Error("The agents' logs couldn't be read.")))
  })
}

function start(): void {
  mkdirSync(app.getPath('userData'), { recursive: true })
  // The pages only need to copy text, and not the camera or location. Electron would allow them all.
  const mayUse = (permission: string) => permission === 'clipboard-sanitized-write'
  session.defaultSession.setPermissionRequestHandler((_contents, permission, answer) => answer(mayUse(permission)))
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => mayUse(permission))
  // Not Documents: OneDrive often syncs it, and can lock files while agents work.
  const root = path.join(app.getPath('home'), 'Lemonade')
  const db = openDb(path.join(app.getPath('userData'), 'lemonade.db'), root)
  app.on('will-quit', db.close)
  const setup = createSetup((url) => shell.openExternal(url))
  app.on('will-quit', setup.cancelSignIn)
  const accounts = createAccounts(setup.getClaude, (url) => shell.openExternal(url))
  app.on('will-quit', accounts.cancelAgentSignIns)
  const installer = createInstaller()
  app.on('will-quit', installer.cancelInstall)
  const onApps = () => win?.webContents.send('apps')
  const places = watchPlaces(onApps)
  app.on('will-quit', places.stop)
  const blender = linkBlender(path.join(app.getPath('userData'), 'blender.json'), onApps)
  app.on('will-quit', blender.stop)
  const blenderSetup = createBlenderSetup(blenderAddon)
  try {
    blenderSetup.updateBlender()
  } catch (error) {
    // Blender's folder may be locked or read-only. The rest of Lemonade works without it.
    console.error("Blender's add-on couldn't be updated:", error)
  }
  const onTurn = (event: TurnEvent) => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('turn', event)
    if (isBigNews(event)) alertNeedsYou(turns.getState())
  }
  const updater = createUpdater((agent) => {
    const { threads, working } = turns.getState()
    return threads.some(({ id, cli }) => cli === agent && id in working)
  }, onApps)
  app.on('will-quit', updater.stop)
  const skills = createSkills(path.join(app.getPath('userData'), 'skills'), {
    'blender-models': blenderModels,
    'roblox-building': robloxBuilding,
    'roblox-scripts': robloxScripts,
  })
  async function run(turn: Turn): Promise<void> {
    await updater.whenReady(turn.cli, turn.stop)
    if (turn.stop.aborted) return
    return { claude: runTurn, codex: runCodexTurn, antigravity: runAntigravityTurn }[turn.cli]({ ...turn, skills: skills.describeSkills() })
  }
  const turns = createTurns(db, run, onTurn, () => places.getOpen().places, blender.getBlender, async (agent) => (await getAgentDetails(agent)).models)
  const getState = (): State => ({ ...turns.getState(), open: places.getOpen(), blenderOpen: blender.getBlender() !== null, updates: updater.getUpdates(), appUpdate: appUpdater.getUpdate() })
  const countWorking = () => Object.keys(turns.getState().working).length
  const appUpdater = createAppUpdater(autoUpdater, () => countWorking() > 0 || updater.getUpdates().some(({ updating }) => updating), onApps)
  app.on('will-quit', appUpdater.stop)
  function checkIdle(): void {
    if (countWorking() > 0) throw new Error('Stop the working threads before signing out.')
  }
  function signOut(): Promise<void> {
    checkIdle()
    return setup.signOut()
  }
  function signOutAgent(agent: BrowserAgent): Promise<void> {
    checkIdle()
    return accounts.signOutAgent(agent)
  }

  const theme = createTheme(path.join(app.getPath('userData'), 'theme'), path.join(app.getPath('userData'), 'palette'))

  // One by one, so nothing else these can do is open to the window.
  const calls: Calls = {
    ...createVault(path.join(app.getPath('userData'), 'vault-path'), () => chooseFolder(app.getPath('home')), captureScreen),
    getState,
    getSkills: skills.getSkills,
    createSkill: skills.createSkill,
    chooseFolder: () => chooseFolder(root),
    isFolder,
    getBranch,
    openFile,
    createGroup: db.createGroup,
    renameGroup: db.renameGroup,
    setFolder: turns.setFolder,
    setPinned: db.setPinned,
    createThread: (groupId) => db.createThread(groupId),
    handOff: turns.handOff,
    setSettled: turns.setSettled,
    setAccess: turns.setAccess,
    moveThread: db.moveThread,
    getConversation: turns.getConversation,
    getStep: db.getStep,
    getChanges: db.getChanges,
    sendMessage: turns.sendMessage,
    getImage: db.getImage,
    stopTurn: turns.stopTurn,
    answerApproval: turns.answerApproval,
    getClaude: setup.getClaude,
    getAgents: accounts.getAgents,
    updateAgents: updater.updateAgents,
    updateApp: appUpdater.updateApp,
    getAgentDetails,
    redeemReset,
    signInAgent: accounts.signInAgent,
    openAgentSignInPage: accounts.openAgentSignInPage,
    cancelAgentSignIn: accounts.cancelAgentSignIn,
    signOutAgent,
    getUsage,
    openUsage,
    installAgent: installer.installAgent,
    cancelInstall: installer.cancelInstall,
    signIn: setup.signIn,
    openSignInPage: setup.openSignInPage,
    sendSignInCode: setup.sendSignInCode,
    cancelSignIn: setup.cancelSignIn,
    signOut,
    getTheme: theme.getTheme,
    setTheme: theme.setTheme,
    setPalette: theme.setPalette,
    getBlender: blenderSetup.getBlender,
    setUpBlender: blenderSetup.setUpBlender,
  }
  for (const [name, call] of Object.entries(calls)) {
    ipcMain.handle(name, (event, ...args) => {
      // Only Lemonade's own pages, not a frame in them.
      if (![win, usageWin].some((window) => window && event.senderFrame === window.webContents.mainFrame)) {
        throw new Error("Only Lemonade's windows can ask for this.")
      }
      return (call as (...args: unknown[]) => unknown)(...args)
    })
  }
  createWindow()
  createTray()
  updater.start()
  // Only an installed copy can be updated.
  if (app.isPackaged) appUpdater.start()
  keepWorking(countWorking, turns.stopAll)
}

function createTray(): void {
  tray = new Tray(nativeImage.createFromPath(iconFile).resize({ width: 32, quality: 'best' }))
  tray.setToolTip('Lemonade')
  tray.on('click', showWindow)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Lemonade', click: showWindow },
      { label: 'Quit', click: () => app.quit() },
    ]),
  )
}

/** While threads are working, closing the window only hides it, and quitting asks first. */
function keepWorking(countWorking: () => number, stopAll: () => Promise<void>): void {
  let state: 'open' | 'asking' | 'quitting' = 'open'

  win?.on('close', (event) => {
    if (state === 'quitting' || countWorking() === 0) return
    event.preventDefault()
    usageWin?.close()
    win?.hide()
  })

  app.on('before-quit', (event) => {
    if (state === 'quitting' || countWorking() === 0) return
    event.preventDefault()
    if (state === 'open') void askToQuit()
  })

  async function askToQuit(): Promise<void> {
    state = 'asking'
    const count = countWorking()
    showWindow()
    const { response } = await dialog.showMessageBox(win!, {
      type: 'question',
      message: count === 1 ? 'A thread is still working. Stop it and quit?' : `${count} threads are still working. Stop them and quit?`,
      detail: 'What they wrote so far is saved, and you can carry on later.',
      buttons: ['Stop and quit', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    })
    if (response !== 0) {
      state = 'open'
      return
    }
    usageWin?.close()
    win?.hide()
    await stopAll()
    state = 'quitting'
    app.quit()
  }
}

if (app.requestSingleInstanceLock()) {
  // Windows files notifications under this. The installer has to use the same one.
  app.setAppUserModelId('com.lemonade.app')
  app.on('second-instance', showWindow)
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(start).catch((error: unknown) => {
    dialog.showErrorBox("Lemonade couldn't start", String(error))
    app.quit()
  })
} else {
  app.quit()
}

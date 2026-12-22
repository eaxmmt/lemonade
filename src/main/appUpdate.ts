import type { AppUpdater } from 'electron-updater'
import type { AppUpdate } from '../shared.ts'

const LOOK_EVERY = 60 * 60_000

type Source = Pick<AppUpdater, 'autoDownload' | 'autoInstallOnAppQuit' | 'checkForUpdates' | 'downloadUpdate' | 'quitAndInstall' | 'on'>

/**
 * Looks for new versions of Lemonade among its GitHub releases. Nothing is downloaded until the user asks.
 * `isBusy` says whether a restart would interrupt something, and `onChange` runs when `getUpdate` has something new.
 */
export function createAppUpdater(source: Source, isBusy: () => boolean, onChange: () => void) {
  let update: AppUpdate | null = null
  let timer: NodeJS.Timeout | undefined

  function set(change: AppUpdate): void {
    update = change
    onChange()
  }

  /** The rest of a failed download's message can be a page of headers. */
  function fail(error: unknown): void {
    const [message] = (error instanceof Error ? error.message : String(error)).split('\n')
    if (update) set({ ...update, stage: update.stage === 'downloading' ? 'found' : update.stage, error: message! })
  }

  source.autoDownload = false
  source.autoInstallOnAppQuit = false
  source.on('download-progress', ({ percent }) => {
    const whole = Math.floor(percent)
    if (update?.stage === 'downloading' && whole !== update.percent) set({ ...update, percent: whole })
  })
  // Failed downloads are reported here too, but `download` already handles those. An installer that can't start is only reported here.
  source.on('error', (error) => {
    if (update?.stage === 'ready') fail(error)
  })

  async function look(): Promise<void> {
    if (update && update.stage !== 'found') return
    // Offline, what was found before still counts.
    const found = await source.checkForUpdates().catch(() => null)
    if (!found?.isUpdateAvailable || (update && update.stage !== 'found')) return
    const { version } = found.updateInfo
    if (version !== update?.version) set({ version, stage: 'found', percent: 0, error: null })
  }

  async function download({ version }: AppUpdate): Promise<void> {
    set({ version, stage: 'downloading', percent: 0, error: null })
    try {
      await source.downloadUpdate()
      set({ version, stage: 'ready', percent: 100, error: null })
    } catch (error) {
      fail(error)
    }
  }

  return {
    look,

    start(): void {
      void look()
      timer = setInterval(() => void look(), LOOK_EVERY)
    },

    stop: (): void => clearInterval(timer),

    getUpdate: (): AppUpdate | null => update,

    /** Downloads the update, or restarts into it once that's done. */
    async updateApp(): Promise<void> {
      if (update?.stage === 'found') return download(update)
      if (update?.stage !== 'ready') return
      if (isBusy()) throw new Error('Lemonade can restart once no thread is working and no agent is being updated.')
      source.quitAndInstall(true, true)
    },
  }
}

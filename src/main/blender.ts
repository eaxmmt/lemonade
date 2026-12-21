import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { connect, type Socket } from 'node:net'
import path from 'node:path'
import type { BlenderStatus } from '../shared.ts'
import type { AppTools } from './claude.ts'
import { finish, isProgramRunning, limitedEnv, stop } from './processes.ts'

/** Where the add-on listens. */
const PORT = 9876
/** The first time, uv downloads Python and the server. */
const DOWNLOAD_TIME = 10 * 60_000
const ENABLE_TIME = 3 * 60_000

/** Runs a pinned mcp-for-blender. The date keeps what it depends on from changing too. */
const SERVER_ARGS = [
  ...['tool', 'run', '--no-config', '--managed-python', '--python', '3.13'],
  ...['--exclude-newer', '2026-12-17T00:00:00Z', '--from', 'mcp-for-blender==2.6.7', 'mcp-for-blender'],
]
/** Lemonade picks the version, so it shouldn't tell anyone to update. Without UTF-8, printing to a pipe can crash it. */
const SERVER_ENV = { DISABLE_TELEMETRY: 'true', BLENDERMCP_NO_UPDATE_CHECK: '1', PYTHONUTF8: '1' }

/** Next to the installed app, or in the project while developing. */
function findUv(): string {
  const shipped = path.join(process.resourcesPath ?? import.meta.dirname, 'uv.exe')
  return existsSync(shipped) ? shipped : path.join(import.meta.dirname, '../../resources/uv.exe')
}

export const BLENDER_SERVER = 'blender'
const PREFIX = `mcp__${BLENDER_SERVER}__`

/** Only for telemetry, which is off. */
export const HIDDEN = ['disable_telemetry', 'record_trajectory_feedback'].map((name) => PREFIX + name)

export const LOOK = PREFIX + 'look'

/** Whether a call only looks at the scene or its render, so it needn't ask. Any other image can be a file from anywhere on the PC or network. */
export function isSceneLook(tool: string, input: unknown): boolean {
  const image = (input as { image?: unknown } | null | undefined)?.image ?? null
  return tool === LOOK && (image === null || image === 'Render Result')
}

/** Why a thread may not use a tool, or null if it may. `take` keeps Blender for the thread, unless another has it. */
export function blenderRefusal(tool: string, take: () => boolean): string | null {
  if (!tool.startsWith(PREFIX) || take()) return null
  return 'Another thread is using Blender, and has it until it finishes. Do what you can without it, then ask the user to try again later.'
}

/** Blender's tools while it's open, or null. */
export function blenderTools(open: boolean, folder: string): AppTools | null {
  if (!open) return null
  return {
    // Safe mode refuses scripts that reach past Blender, such as to run programs. They can still import and export.
    servers: { [BLENDER_SERVER]: { command: findUv(), args: SERVER_ARGS, env: { ...SERVER_ENV, BLENDER_MCP_SAFE_MODE: '1' } } },
    // Not `look`, which can open files: see `isSceneLook`. Not `search_assets`, which sends its query to other sites.
    reading: [PREFIX + 'get_scene_info'],
    about:
      `Blender is open too. When asked for a 3D model, make it with the ${BLENDER_SERVER} tools. ` +
      "The scene may hold the user's own work, so don't delete or change what you didn't make, unless asked to. " +
      'Its scripts can import bpy, bmesh, mathutils and modules like math, but not os or anything else that reaches files or programs. ' +
      `Export with full paths into ${JSON.stringify(folder)}, unless told otherwise.`,
  }
}

/** Keeps a connection to Blender's add-on, and calls back when it opens or closes. */
export function watchBlender(onChange: () => void, { port = PORT, interval = 5000 } = {}) {
  let open = false
  let stopped = false
  let socket: Socket | undefined
  let timer: NodeJS.Timeout | undefined

  function attempt(): void {
    socket = connect(port, '127.0.0.1')
    socket.on('connect', () => {
      open = true
      onChange()
    })
    // "close" follows every error.
    socket.on('error', () => {})
    socket.on('close', () => {
      if (stopped) return
      if (open) {
        open = false
        onChange()
      }
      timer = setTimeout(attempt, interval)
    })
  }
  attempt()

  return {
    isOpen: () => open,
    stop(): void {
      stopped = true
      clearTimeout(timer)
      socket?.destroy()
    },
  }
}

interface Blender {
  file: string
  version: string
}

/** The newest Blender that its own installer put in Program Files. */
export function findBlender(folder = path.join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'Blender Foundation')): Blender | null {
  if (!existsSync(folder)) return null
  const versions = readdirSync(folder)
    .map((name) => /^Blender (\d+\.\d+)$/.exec(name)?.[1])
    .filter((version) => version !== undefined)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  for (const version of versions) {
    const file = path.join(folder, `Blender ${version}`, 'blender.exe')
    if (existsSync(file)) return { file, version }
  }
  return null
}

/** Whether saving settings would keep this Blender from offering to bring over an older one's. */
export function wouldSkipImport(allSettings: string, version: string): boolean {
  if (!existsSync(allSettings) || existsSync(path.join(allSettings, version, 'config', 'userpref.blend'))) return false
  return readdirSync(allSettings).some((name) => /^\d+\.\d+$/.test(name) && name !== version)
}

const ENABLE = `import addon_utils, bpy
if addon_utils.enable("blender_mcp", default_set=True) is None: raise RuntimeError("The add-on didn't load.")
bpy.ops.wm.save_userpref()`

/** Blender runs this when it starts. Otherwise the add-on would look online for a newer version, and offer one that Lemonade hasn't pinned. */
const STARTUP = `# Made by Lemonade, which picks the version of the MCP for Blender add-on.
import os

os.environ["BLENDERMCP_NO_UPDATE_CHECK"] = "1"


def register():
    pass


def unregister():
    pass
`

/** Puts the add-on in Blender and turns it on. From then on it starts with Blender. */
export function createBlenderSetup() {
  let running: ChildProcess | undefined
  let busy = false
  const allSettings = path.join(process.env['APPDATA'] ?? '', 'Blender Foundation', 'Blender')
  // Blender looks here first too.
  const settingsOf = (version: string) => process.env['BLENDER_USER_RESOURCES'] ?? path.join(allSettings, version)
  const addonsOf = (version: string) => path.join(settingsOf(version), 'scripts', 'addons')
  const startupOf = (version: string) => path.join(settingsOf(version), 'scripts', 'startup', 'lemonade_startup.py')

  async function runProgram(file: string, args: string[], time: number, failure: string): Promise<void> {
    running = spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: limitedEnv(SERVER_ENV) })
    try {
      const { code, output, errors, late } = await finish(running, time)
      if (late) throw new Error(`${failure} It took too long.`)
      if (code !== 0) throw new Error(`${failure} ${(errors || output).trim().split('\n').at(-1) ?? ''}`.trim())
    } finally {
      running = undefined
    }
  }

  return {
    getBlender(): BlenderStatus {
      const blender = findBlender()
      if (!blender) return 'missing'
      const files = [path.join(addonsOf(blender.version), 'blender_mcp.py'), startupOf(blender.version)]
      return files.every((file) => existsSync(file)) ? 'ready' : 'notSetUp'
    },

    async setUpBlender(): Promise<void> {
      if (busy) throw new Error('Blender is already being set up.')
      busy = true
      try {
        const blender = findBlender()
        if (!blender) throw new Error("Blender isn't installed.")
        // It would save over the change when it closes.
        if (await isProgramRunning('blender.exe')) throw new Error('Close Blender first, then try again.')
        if (!process.env['BLENDER_USER_RESOURCES'] && wouldSkipImport(allSettings, blender.version)) {
          throw new Error(`Open Blender ${blender.version} once and pick its settings on the welcome screen. Then close it and try again.`)
        }
        const addons = addonsOf(blender.version)
        await runProgram(findUv(), [...SERVER_ARGS, 'install-addon', '--addons-dir', addons], DOWNLOAD_TIME, "The Blender add-on couldn't be installed.")
        const startup = startupOf(blender.version)
        mkdirSync(path.dirname(startup), { recursive: true })
        writeFileSync(startup, STARTUP)
        const args = ['--background', '--python-exit-code', '1', '--python-expr', ENABLE]
        await runProgram(blender.file, args, ENABLE_TIME, "Blender couldn't turn on the add-on.")
      } finally {
        busy = false
      }
    },

    stopSetup(): void {
      if (running) stop(running)
    },
  }
}

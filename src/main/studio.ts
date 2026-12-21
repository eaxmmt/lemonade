import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import type { OpenPlaces, Place } from '../shared.ts'

/** Starts Studio's own MCP server. */
export const SERVER_FILE = path.join(process.env['LOCALAPPDATA'] ?? '', 'Roblox', 'mcp.bat')

/** Studio's own MCP server, or null if Studio isn't installed. It ends when its input does. */
function startServer(): ChildProcess | null {
  if (!existsSync(SERVER_FILE)) return null
  return spawn('cmd.exe', ['/d', '/s', '/c', `""${SERVER_FILE}""`], {
    windowsHide: true,
    windowsVerbatimArguments: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  })
}

function isStudioRunning(): Promise<boolean> {
  const name = 'RobloxStudioBeta.exe'
  return new Promise((resolve) => {
    execFile('tasklist.exe', ['/fi', `imagename eq ${name}`, '/fo', 'csv', '/nh'], { windowsHide: true }, (_error, stdout) =>
      resolve(stdout.includes(name)),
    )
  })
}

/** Keeps asking Studio which places are open, and calls back when that changes. Its server runs only while Studio does. */
export function watchPlaces(
  onChange: () => void,
  { start = startServer, isRunning = isStudioRunning, interval = 2000, closedInterval = 5000, time = 10_000 } = {},
) {
  let open: OpenPlaces = { places: [], unseen: false }
  let server: ReturnType<typeof connect> | undefined
  let timer: NodeJS.Timeout | undefined
  let stopped = false

  async function list(): Promise<Place[]> {
    if (!server) {
      const child = start()
      if (!child) return []
      server = connect(child, time)
      await server.request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'lemonade', version: '0.1.0' },
      })
      server.send({ method: 'notifications/initialized' })
    }
    return parsePlaces(await server.request('tools/call', { name: 'list_roblox_studios', arguments: {} }))
  }

  async function check(): Promise<void> {
    let places: Place[] = []
    let running = server !== undefined || (await isRunning())
    if (stopped) return
    if (running) {
      try {
        places = await list()
      } catch {
        // The next check starts a new one.
        server?.close()
        server = undefined
      }
      running = places.length > 0 || (await isRunning())
    }
    if (stopped) return
    if (!running) {
      server?.close()
      server = undefined
    }
    const next = { places, unseen: running && places.length === 0 }
    if (JSON.stringify(next) !== JSON.stringify(open)) {
      open = next
      onChange()
    }
    timer = setTimeout(check, running ? interval : closedInterval)
  }
  void check()

  return {
    getOpen: () => open,
    stop(): void {
      stopped = true
      clearTimeout(timer)
      server?.close()
    },
  }
}

/** Speaks MCP with a server, one request at a time. */
function connect(child: ChildProcess, time: number) {
  let lastId = 0
  let waiting: { id: number; resolve: (result: unknown) => void; reject: (error: Error) => void } | undefined
  let ended = false

  function fail(): void {
    ended = true
    waiting?.reject(new Error("Studio's MCP server ended."))
  }
  child.on('error', fail)
  child.on('exit', fail)
  // Writing to a server that just ended.
  child.stdin!.on('error', fail)
  createInterface({ input: child.stdout! }).on('line', (line) => {
    let reply: { id?: number; result?: unknown }
    try {
      reply = JSON.parse(line)
    } catch {
      return
    }
    if (reply.id === waiting?.id) waiting?.resolve(reply.result)
  })

  const send = (message: object) => child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)

  return {
    send,
    async request(method: string, params: object): Promise<unknown> {
      if (ended) throw new Error("Studio's MCP server ended.")
      const id = ++lastId
      let late: NodeJS.Timeout | undefined
      try {
        return await new Promise((resolve, reject) => {
          waiting = { id, resolve, reject }
          late = setTimeout(() => reject(new Error("Studio's MCP server didn't answer.")), time)
          send({ id, method, params })
        })
      } finally {
        clearTimeout(late)
        waiting = undefined
      }
    },
    close: () => child.stdin!.end(),
  }
}

/** Reads the answer of Studio's `list_roblox_studios`. */
export function parsePlaces(result: unknown): Place[] {
  const { content, isError } = result as { content: { text: string }[]; isError?: boolean }
  if (isError) throw new Error(content[0]?.text)
  const { studios } = JSON.parse(content[0]!.text) as {
    studios: { id: string; name: string | null; placeId?: number; file?: string }[]
  }
  // Studio lists them in any order, and the same place can be open twice.
  studios.sort((a, b) => a.id.localeCompare(b.id))
  const places = new Map<string, Place>()
  for (const { id: studioId, name, placeId, file } of studios) {
    const id = placeId ? String(placeId) : null
    const title = id ? name?.replace(/ \(placeId: \d+\)$/, '') : (file ?? name)?.replace(/\.rbxlx?$/i, '')
    // Studio takes a moment to name a place it just opened.
    const key = id ?? `file:${title?.toLowerCase()}`
    if (title && !places.has(key)) places.set(key, { placeId: id, name: title, studioId })
  }
  return [...places.values()].sort((a, b) => a.name.localeCompare(b.name))
}

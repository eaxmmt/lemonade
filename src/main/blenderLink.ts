import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo, type Socket } from 'node:net'

/** What Blender answers with. Images are PNGs in base64. */
export interface BlenderAnswer {
  text: string
  images?: string[]
}

/** Has Blender do something. Rejects with Blender's own words if it couldn't. */
export type AskBlender = (command: string, params: object) => Promise<BlenderAnswer>

/** Until Blender has proven that it's Blender, it gets this long and may say this much. */
const PROOF_TIME = 5000
const MAX_PROOF = 1000

/**
 * Waits for Lemonade's add-on in Blender to connect, and calls back when it does or goes. The add-on finds the port and
 * the key in `file`, which only this Windows user can read. Both sides prove that they know the key without sending it,
 * so nobody else can use Blender, or pass for Lemonade once it's closed.
 */
export function linkBlender(file: string, onChange: () => void) {
  const key = randomBytes(32)
  let ask: AskBlender | null = null
  const sockets = new Set<Socket>()

  const server = createServer((socket) => {
    // One Blender at a time. Others keep trying.
    if (ask) return void socket.destroy()
    sockets.add(socket)
    const ours = randomBytes(32).toString('hex')
    const late = setTimeout(() => socket.destroy(), PROOF_TIME)
    const waiting = new Map<number, { resolve: (answer: BlenderAnswer) => void; reject: (error: Error) => void }>()
    let lastId = 0
    let mine: AskBlender | null = null
    let parts: string[] = []
    const send = (message: object) => socket.write(`${JSON.stringify(message)}\n`)

    function hear(line: string): void {
      const message = JSON.parse(line)
      if (mine) {
        const request = waiting.get(message.id)
        waiting.delete(message.id)
        if (message.error === undefined) request?.resolve(message.result)
        else request?.reject(new Error(message.error))
        return
      }
      const theirs = String(message.nonce)
      const prove = (who: string) => createHmac('sha256', key).update(`${who} ${ours} ${theirs}`).digest('hex')
      if (ask || !isSame(String(message.proof), prove('blender'))) return void socket.destroy()
      clearTimeout(late)
      send({ proof: prove('lemonade') })
      ask = mine = (command, params) =>
        new Promise((resolve, reject) => {
          if (socket.destroyed) return reject(new Error('Blender was closed.'))
          waiting.set(++lastId, { resolve, reject })
          send({ id: lastId, command, params })
        })
      onChange()
    }

    socket.setEncoding('utf8').on('data', (data: string) => {
      const [first, ...rest] = data.split('\n')
      parts.push(first!)
      if (!mine && parts.reduce((length, part) => length + part.length, 0) > MAX_PROOF) return void socket.destroy()
      try {
        for (const next of rest) {
          hear(parts.join(''))
          parts = [next]
        }
      } catch {
        // Not something the add-on would say.
        socket.destroy()
      }
    })
    // "close" follows every error.
    socket.on('error', () => {})
    socket.on('close', () => {
      clearTimeout(late)
      sockets.delete(socket)
      for (const { reject } of waiting.values()) reject(new Error('Blender was closed.'))
      if (!mine || ask !== mine) return
      ask = null
      onChange()
    })
    send({ nonce: ours })
  })
  const report = (error: unknown) => console.error("Blender can't connect:", error)
  server.on('error', report)
  server.listen(0, '127.0.0.1', () => {
    try {
      writeFileSync(file, JSON.stringify({ port: (server.address() as AddressInfo).port, key: key.toString('hex') }), { mode: 0o600 })
    } catch (error) {
      // The disk may be full, or the file locked. The rest of Lemonade works without Blender.
      report(error)
    }
  })

  return {
    /** Null while Blender isn't open. */
    getBlender: () => ask,
    stop(): void {
      server.close()
      for (const socket of sockets) socket.destroy()
      try {
        rmSync(file, { force: true })
      } catch {
        // Left behind, it only leads to a port that nobody answers with the right proof.
      }
    },
  }
}

function isSame(given: string, expected: string): boolean {
  const [a, b] = [Buffer.from(given), Buffer.from(expected)]
  return a.length === b.length && timingSafeEqual(a, b)
}

export interface Attachment {
  file: File
  /** Shows the image. It lasts until it's revoked. */
  url: string
}

interface Unsent {
  text: string
  images: Attachment[]
  /** It's on its way, so it can't change until that worked or failed. */
  sending: boolean
}

/** What's typed and attached but not sent in each thread, so switching threads doesn't lose it, even while it's being sent. */
const unsent = new Map<string, Unsent>()
const listeners = new Set<() => void>()
const nothing: Unsent = { text: '', images: [], sending: false }

export function subscribeUnsent(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const unsentIn = (threadId: string): Unsent => unsent.get(threadId) ?? nothing

export function changeUnsent(threadId: string, change: Partial<Unsent>): void {
  unsent.set(threadId, { ...unsentIn(threadId), ...change })
  for (const listener of listeners) listener()
}

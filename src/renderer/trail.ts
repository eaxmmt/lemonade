/** The threads that were shown, oldest first, and which of them is shown now. */
export interface Trail {
  ids: string[]
  at: number
}

const LIMIT = 50

/** Goes to a thread. As in a browser, that forgets the ones ahead. */
export function visit({ ids, at }: Trail, id: string): Trail {
  if (ids[at] === id) return { ids, at }
  const next = [...ids.slice(0, at + 1), id].slice(-LIMIT)
  return { ids: next, at: next.length - 1 }
}

/** Goes one step back or forward. Null if there's nothing there. */
export function step({ ids, at }: Trail, by: -1 | 1): Trail | null {
  return ids[at + by] === undefined ? null : { ids, at: at + by }
}

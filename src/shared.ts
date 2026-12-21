/** A place or a project: somewhere for agents to work. */
export interface Group {
  id: string
  name: string
  folder: string
  /** Roblox place ID, when the group is a published place. */
  placeId: string | null
}

export interface Thread {
  id: string
  groupId: string
  title: string
  cli: 'claude' | 'codex'
  /** The CLI's own session ID, once it has one. */
  sessionId: string | null
  settledAt: number | null
}

export interface Message {
  id: number
  threadId: string
  role: 'user' | 'assistant'
  text: string
}

export interface State {
  groups: Group[]
  threads: Thread[]
}

/** Everything the window can ask the main process to do. */
export interface Api {
  getState(): Promise<State>
  chooseFolder(): Promise<string | null>
  /** Without a folder, the group gets its own inside the Lemonade folder in the user's home folder. */
  createGroup(name: string, folder: string | null): Promise<void>
  renameGroup(id: string, name: string): Promise<void>
  createThread(groupId: string): Promise<string>
  renameThread(id: string, title: string): Promise<void>
  setSettled(id: string, settled: boolean): Promise<void>
}

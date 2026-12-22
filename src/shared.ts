/** A folder for agents to work in, such as for a place or a project. */
export interface Group {
  id: string
  name: string
  folder: string
  /** Roblox place ID, when the group is a published place. */
  placeId: string | null
  /** Stays in the sidebar without active threads. */
  pinned: boolean
}

/** A place that's open in Roblox Studio. */
export interface Place {
  /** Null for a local file. */
  placeId: string | null
  name: string
  /** Changes every time the place is opened. */
  studioId: string
}

/** Local files have no ID to go by, only their name. */
export function isFor(group: Group, place: Place): boolean {
  if (group.placeId || place.placeId) return group.placeId === place.placeId
  return group.name.toLowerCase() === place.name.toLowerCase()
}

/** The group for a folder. Windows ignores case, and a slash at the end changes nothing. */
export function findByFolder(groups: Group[], folder: string): Group | undefined {
  const plain = (folder: string) => folder.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase()
  return groups.find((group) => plain(group.folder) === plain(folder))
}

/** Groups without active threads are only found by searching, unless they're pinned. */
export function isListed(group: Group, threads: Thread[]): boolean {
  return group.pinned || threads.some((thread) => thread.groupId === group.id && thread.settledAt === null)
}

export interface OpenPlaces {
  places: Place[]
  /** Studio is running, but doesn't say what's open. */
  unseen: boolean
}

/** The CLIs that threads can use. */
export type Cli = 'claude' | 'codex' | 'antigravity'

/**
 * What a thread's agent may do by itself. Asking first is the user's call each time, auto lets a model decide
 * what's safe, and full never asks. None of them reach another thread's place.
 */
export const ACCESS = ['ask', 'auto', 'full'] as const
export type Access = (typeof ACCESS)[number]

export interface Thread {
  id: string
  groupId: string
  title: string
  /** Another one can take over, but not its session. It's told what was said instead. */
  cli: Cli
  /** The CLI's own session ID, once it has one. */
  sessionId: string | null
  access: Access
  settledAt: number | null
  /** When it was created or last got a message. Null if that was before this was saved. */
  activeAt: number | null
  /** The thread it was handed off from, whose conversation it continues. */
  continuesId: string | null
  /** The thread whose agent started it, to do a task. */
  parentId: string | null
  /** Estimated dollars so far at API prices, whatever actually pays. Null until its first turn ends. */
  cost: number | null
  /** The part of its cost from before its current session. */
  earlierCost: number
  /** How full its context is, as a percentage. */
  context: number | null
  /** How many edits it has made. */
  editCount: number
}

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** What answers a message. */
export interface ModelSettings {
  cli: Cli
  /** The model's ID, as its CLI knows it. */
  model: string
  effort: Effort
}

export interface Image {
  /** Such as image/png. */
  type: string
  data: Uint8Array
}

export interface Message {
  id: number
  threadId: string
  role: 'user' | 'assistant'
  text: string
  /** IDs of the images sent with it. */
  images: number[]
  /** IDs of the threads whose conversations were sent along with it. */
  threads: string[]
  /** How long the turn took, in milliseconds, on its last reply. Null on other messages. */
  worked: number | null
  /** The CLI it was sent to. Null on replies. */
  cli: Cli | null
}

/** The CLIs whose accounts and usage Lemonade shows. */
export type Agent = 'codex' | 'claude' | 'antigravity'

/** An amount for each kind of token. */
export type TokenSplit = Record<'input' | 'cacheRead' | 'cacheWrite' | 'output', number>

/** The ones that sign in with only a browser. Claude Code needs a code from the page. */
export type BrowserAgent = Exclude<Agent, 'claude'>

/** Whether an agent is installed, and who it's signed in as. */
export interface AgentStatus {
  agent: Agent
  state: 'missing' | 'signedOut' | 'signedIn' | 'unknown'
  /** Its program. */
  path: string | null
  version: string | null
  account: string | null
  /** What pays for it, such as "Claude Pro". */
  plan: string | null
}

/** A version of Lemonade that's newer than this one. */
export interface AppUpdate {
  version: string
  /** Found and waiting for the user, being downloaded, or ready for a restart. */
  stage: 'found' | 'downloading' | 'ready'
  /** How much is downloaded. */
  percent: number
  /** Why it couldn't be downloaded or installed last time. */
  error: string | null
}

/** A version of an agent that's newer than the installed one. */
export interface AgentUpdate {
  agent: Agent
  version: string
  /** It's being installed. */
  updating: boolean
  /** Why it couldn't be installed last time. */
  error: string | null
}

/** What only a signed-in agent can say. */
export interface AgentDetails {
  /** These two may say more than its status does. */
  account: string | null
  plan: string | null
  /** Empty if no plan limits apply, as with an API key. */
  limits: Limit[]
  /** Resets saved up to use at any time. Null if the agent doesn't say. */
  resets: SavedResets | null
  /** Best first. Empty if it didn't say. */
  models: AgentModel[]
}

/** A model that an agent offers to this account. */
export interface AgentModel {
  /** What the agent knows it by. */
  id: string
  name: string
  /** There's a newer one to use instead. */
  older: boolean
}

/** What one agent used of one model in one day. */
export interface UsageRow {
  /** An index into the days that were asked for. */
  day: number
  agent: Agent
  model: string
  tokens: TokenSplit
  /** Dollars at API prices. */
  cost: TokenSplit
  /** What reading from the cache saved, compared to sending it all again. */
  saved: number
  /** Whether the model's prices are known. */
  priced: boolean
}

/** Everything the agents did on this PC, in Lemonade or not. */
export interface UsageReport {
  rows: UsageRow[]
  /** With the last day each was used. */
  sessions: { agent: Agent; day: number }[]
}

/** One of the plan's usage limits. */
export interface Limit {
  name: string
  /** How much is used. */
  percent: number
  resetsAt: number | null
  /** How long it takes from one reset to the next. */
  hours: number
}

export interface SavedResets {
  count: number
  /** When the first of them expires. */
  expiresAt: number | null
}

/** What came of using a saved reset, in Codex's words. */
export type ResetOutcome = 'reset' | 'nothingToReset' | 'noCredit' | 'alreadyRedeemed'

/** One edit an agent made. */
export interface Change {
  id: number
  /** A full path, or a Studio script such as game.ServerScriptService.Jump. */
  file: string
  inStudio: boolean
  added: number
  removed: number
  /** Each starts with "+", "-" or a space, or with "@@" between parts of the file. */
  lines: string[]
}

/** What an agent can be seen doing. Anything unusual is a tool. */
export type StepKind = 'thinking' | 'command' | 'read' | 'search' | 'edit' | 'web' | 'agent' | 'tool'

/** One thing an agent did or thought on the way to its reply. */
export interface Step {
  id: number
  /** The message it came after. */
  messageId: number
  kind: StepKind
  /** What it was about, such as a command or a file. */
  subject: string
  /** Stopped ones never said how they ended. */
  state: 'running' | 'done' | 'failed' | 'stopped'
}

/** The long parts of a step, which are only loaded once it's opened. */
export interface StepDetails {
  /** Exactly what it was asked to do, or the whole thought. */
  detail: string | null
  /** What came back. */
  output: string | null
}

/** Something an agent wants to do, waiting for the user's answer. */
export interface Approval {
  id: string
  title: string
  /** Exactly what would run or change. */
  detail: string
  /** What "Always allow" would cover, or null if it can't be offered. */
  always: string | null
}

export type Answer = 'allow' | 'always' | 'deny'

export interface Conversation {
  messages: Message[]
  /** Oldest first. */
  steps: Step[]
  /** The text being written now. Null when the thread isn't working. */
  draft: string | null
  /** Oldest first. */
  approvals: Approval[]
  /** Why the last turn failed. */
  error: string | null
}

/** News from a working thread: its latest draft, a step that started or changed or, without either, a conversation worth loading again. */
export interface TurnEvent {
  threadId: string
  draft?: string
  step?: Step
}

/** Whether news is about more than the conversation it's in. Drafts and steps come often, and never are. */
export const isBigNews = ({ draft, step }: TurnEvent) => draft === undefined && step === undefined

export interface State {
  groups: Group[]
  threads: Thread[]
  /** When each working thread's turn started, by thread ID. */
  working: Record<string, number>
  /** IDs of the working threads that are waiting for an approval. */
  needsYou: string[]
  open: OpenPlaces
  /** Blender is open, with its add-on running. */
  blenderOpen: boolean
  /** The Studio window that each working thread's place is open in, as its `studioId` by thread ID. */
  inStudio: Record<string, string>
  /** IDs of the working threads that have used Studio's tools this turn. */
  usingStudio: string[]
  /** ID of the working thread that has Blender. */
  usingBlender: string | null
  updates: AgentUpdate[]
  appUpdate: AppUpdate | null
}

/** Instructions for one kind of work, which agents read when it fits. */
export interface Skill {
  name: string
  /** When to use it. Empty if it doesn't say, and then agents only have its name to go by. */
  description: string
  /** Its SKILL.md. */
  file: string
}

/** Whether Claude Code is installed and signed in. */
export type ClaudeStatus = 'missing' | 'signedOut' | 'ready'

export interface ClaudeAccount {
  status: ClaudeStatus
  /** Null when Claude Code doesn't say, as with an API key. */
  email: string | null
  /** What pays for it, such as "Claude Pro". */
  plan: string | null
}

/** Whether Blender is installed and has the add-on that lets agents use it. */
export type BlenderStatus = 'missing' | 'notSetUp' | 'ready'

/** A Claude plan, API billing through the Anthropic Console, or an organization's single sign-on. */
export type SignInMethod = 'claudeai' | 'console' | 'sso'

/** Light, dark, or whichever Windows uses. */
export type Theme = 'system' | 'light' | 'dark'

/** The colors of the app, each with a light and a dark version in app.css. */
export type Palette = 'default' | 'citrus' | 'shade' | 'glade' | 'purple'

/** Everything the window can ask the main process to do. */
export interface Api {
  getState(): Promise<State>
  listVault(choose: boolean): Promise<{ root: string; files: string[]; screenshots: string[] } | null>
  takeScreenshot(root: string): Promise<{ file: string; data: Uint8Array }>
  readScreenshot(root: string, file: string): Promise<Uint8Array>
  readNote(root: string, file: string): Promise<string>
  /** The skills every thread can use, with the folder they're in. */
  getSkills(): Promise<{ folder: string; skills: Skill[] }>
  /** Starts a skill for the user to finish. Returns its file. */
  createSkill(title: string, description: string): Promise<string>
  chooseFolder(): Promise<string | null>
  isFolder(folder: string): Promise<boolean>
  /** The branch checked out in a folder, if it's a Git checkout. */
  getBranch(folder: string): Promise<string | null>
  /** Opens a file an agent linked to, from `folder` unless it's a full path. */
  openFile(folder: string, file: string, line: number | null): Promise<void>
  /** Resolves to its ID, or to that of the group the folder already has. Without a folder, it gets its own inside the Lemonade folder in the user's home folder. */
  createGroup(name: string, folder: string | null, placeId?: string | null): Promise<string>
  renameGroup(id: string, name: string): Promise<void>
  /** Points a group at another folder. Fails while any of its threads are working, or if the folder has a group. */
  setFolder(groupId: string, folder: string): Promise<void>
  setPinned(groupId: string, pinned: boolean): Promise<void>
  createThread(groupId: string): Promise<string>
  /** Starts a thread in the same group that knows what was said in this one. Returns its ID. */
  handOff(threadId: string): Promise<string>
  setSettled(id: string, settled: boolean): Promise<void>
  /** Fails while the thread is working. */
  setAccess(id: string, access: Access): Promise<void>
  /** Puts a thread right before another in its group, or last. */
  moveThread(id: string, beforeId: string | null): Promise<void>
  getConversation(threadId: string): Promise<Conversation>
  getStep(id: number): Promise<StepDetails>
  /** Oldest first. */
  getChanges(threadId: string): Promise<Change[]>
  /** Resolves once the message is saved. The reply arrives through `onTurn`. What was said in `attached` threads goes along. */
  sendMessage(threadId: string, text: string, settings: ModelSettings, images: Image[], attached: string[]): Promise<void>
  getImage(id: number): Promise<Image>
  /** Ends a working thread's turn, keeping what was written so far. */
  stopTurn(threadId: string): Promise<void>
  answerApproval(threadId: string, approvalId: string, answer: Answer): Promise<void>
  getClaude(): Promise<ClaudeAccount>
  getAgents(): Promise<AgentStatus[]>
  /** Installs the updates in the state, except for agents that are working. Resolves once done, even if some failed. */
  updateAgents(): Promise<void>
  /** Downloads the new version of Lemonade, or restarts into it once that's done. */
  updateApp(): Promise<void>
  getAgentDetails(agent: Agent): Promise<AgentDetails>
  /** Uses up one of Codex's saved resets, which can't be undone. The other agents don't offer them. */
  redeemReset(): Promise<ResetOutcome>
  /** Resolves once signed in or cancelled. */
  signInAgent(agent: BrowserAgent): Promise<void>
  /** Opens the page again while signing in. */
  openAgentSignInPage(agent: BrowserAgent): Promise<void>
  cancelAgentSignIn(agent: BrowserAgent): Promise<void>
  /** Signs out everything on this PC that uses the agent. */
  signOutAgent(agent: BrowserAgent): Promise<void>
  /** Takes when each day started, oldest first. */
  getUsage(days: number[]): Promise<UsageReport>
  /** Resolves once installed or cancelled. */
  installAgent(agent: Agent): Promise<void>
  cancelInstall(): Promise<void>
  /**
   * Resolves once signed in or cancelled. It opens a page that ends by showing a code for
   * `sendSignInCode`, or a terminal where Claude Code asks for everything itself.
   */
  signIn(method: SignInMethod, inTerminal: boolean): Promise<void>
  /** Opens the page again while signing in. */
  openSignInPage(): Promise<void>
  sendSignInCode(code: string): Promise<void>
  cancelSignIn(): Promise<void>
  /** Signs out everything on this PC that uses Claude Code. */
  signOut(): Promise<void>
  /** Opens the usage in its own window, or brings it to the front. */
  openUsage(): Promise<void>
  getTheme(): Promise<Theme>
  setTheme(theme: Theme): Promise<void>
  /** Colors what's around the pages to match. The pages keep the pick themselves. */
  setPalette(palette: Palette): Promise<void>
  getBlender(): Promise<BlenderStatus>
  /** Puts Lemonade's add-on in Blender, which loads it the next time it starts. */
  setUpBlender(): Promise<void>
  /** Returns a function that stops listening. */
  onTurn(listener: (event: TurnEvent) => void): () => void
  /** Calls back when a place or Blender opens or closes. Returns the same. */
  onApps(listener: () => void): () => void
  /** Calls back when a thread should be shown, as when its notification is clicked. Returns the same. */
  onOpenThread(listener: (threadId: string) => void): () => void
}

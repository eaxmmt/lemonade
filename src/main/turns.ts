import { randomUUID } from 'node:crypto'
import { ACCESS, findByFolder, isFor, type Access, type AgentModel, type Answer, type Approval, type Cli, type Conversation, type Group, type Image, type Message, type ModelSettings, type Place, type State, type TurnEvent } from '../shared.ts'
import { LostSession, type Turn } from './claude.ts'
import { NEW_THREAD, type Db } from './db.ts'
import { pickModel, type Task } from './delegate.ts'
import { describeHistory, describeThread } from './history.ts'
import { isFolder } from './paths.ts'
import { shorten } from './steps.ts'

const TITLE_LENGTH = 60
/** How often a growing draft is sent, in milliseconds. Each time, the window gets and formats all of it. */
const DRAFT_EVERY = 50

const REOPENED =
  "It has the same name as the one used before, but in a new Studio window. If it's a different file, deny this, and the agent goes on without Studio."

/** A title for a thread that starts with this message, cut after a whole word. */
export function titleFrom(message: string): string {
  const text = message.trim().replace(/\s+/g, ' ')
  if (text.length <= TITLE_LENGTH) return text || NEW_THREAD
  return `${text.slice(0, TITLE_LENGTH).replace(/ \S*$/, '')}…`
}

/** Keeps track of which threads are working, and saves what their agents say. */
export function createTurns(
  db: Db,
  runTurn: (turn: Turn) => Promise<void>,
  tell: (event: TurnEvent) => void,
  getPlaces: () => Place[],
  getBlender: Turn['getBlender'],
  getModels: (agent: Cli) => Promise<AgentModel[]>,
) {
  /** A window that can't be told is no reason to lose a turn, or to never end one. */
  function notify(event: TurnEvent): void {
    try {
      tell(event)
    } catch (error) {
      console.error("The window couldn't be told:", error)
    }
  }

  /** The unfinished text of each working thread. */
  const drafts = new Map<string, string>()
  /** Runs for a moment after a thread's draft was sent. What's written meanwhile goes together, once it ends. */
  const draftTimers = new Map<string, NodeJS.Timeout>()
  /** When each working thread's turn started. */
  const started = new Map<string, number>()
  /** Why each thread's last turn failed. */
  const errors = new Map<string, string>()
  /** Stops each working thread's turn. */
  const stops = new Map<string, AbortController>()
  /** The working threads' turns. Each resolves once it has saved everything. */
  const running = new Set<Promise<void>>()
  /** What each working thread is waiting for the user to answer. */
  const approvals = new Map<string, (Approval & { answer: (answer: Answer) => void })[]>()

  /** The working thread that has Blender. Its one scene can't be shared: threads would undo each other's work. */
  let blenderUser: string | undefined
  /** The task each thread waits for. The thread that does it is null while it's about to start. */
  const delegated = new Map<string, { childId: string | null; call: AbortSignal; ended: Promise<void> }>()
  /** Finds the place each working thread is on. Only for those whose place was open when the turn started. */
  const threadPlaces = new Map<string, () => Place | null>()
  /** The working threads that have used Studio's tools this turn. */
  const studioUsers = new Set<string>()

  // From before threads got titles by themselves.
  for (const { id, title } of db.getState().threads) {
    const first = title === NEW_THREAD ? db.getMessages(id)[0] : undefined
    if (first) db.renameThread(id, titleFrom(first.text))
  }

  /** What was said in a thread before a message, and in those it was handed off from. */
  function collect(threadId: string, before = Infinity) {
    const { threads } = db.getState()
    const chain: string[] = []
    const messages: Message[] = []
    for (let id: string | null = threadId; id !== null; id = threads.find((thread) => thread.id === id)?.continuesId ?? null) {
      chain.unshift(id)
      // A thread that was handed off can go on by itself. Only what came before the next one's first message is part of it.
      const next = messages[0]?.id ?? before
      messages.unshift(...db.getMessages(id).filter((message) => message.id < next))
    }
    return { messages, changes: chain.flatMap(db.getChanges) }
  }

  /** For a session that doesn't have it. `sent` leaves out the last message, which goes along by itself, but not the threads attached to it. */
  function getHistory(threadId: string, sent = false): string | null {
    const { messages, changes } = collect(threadId)
    return joinParts([describeHistory(messages.slice(0, sent ? -1 : undefined), changes), describeAttached(messages)])
  }

  /** What was said in the threads attached to these messages, each as far as it was when it was last attached. */
  function describeAttached(messages: Pick<Message, 'id' | 'threads'>[]): string | null {
    const { groups, threads } = db.getState()
    const attached = new Map(messages.flatMap(({ id, threads }) => threads.map((thread) => [thread, id] as const)))
    return joinParts([...attached].map(([id, before]) => {
      const thread = threads.find((thread) => thread.id === id)
      if (!thread) throw new Error('An attached thread no longer exists.')
      const { messages, changes } = collect(id, before)
      return messages.length === 0 ? null : describeThread(thread.title, groups.find((group) => group.id === thread.groupId)!.folder, messages, changes)
    }))
  }

  const joinParts = (parts: (string | null)[]): string | null => parts.filter((part) => part !== null).join('\n\n') || null

  /** Whether the agent has answered or done anything since the last message. */
  function hasResponse(threadId: string): boolean {
    const last = db.getMessages(threadId).at(-1)
    return last?.role === 'assistant' || db.getSteps(threadId).some(({ messageId }) => messageId === last?.id)
  }

  function setDraft(threadId: string, draft: string): void {
    drafts.set(threadId, draft)
    if (!draftTimers.has(threadId)) sendDraft(threadId, draft)
  }

  function sendDraft(threadId: string, draft: string): void {
    const timer = setTimeout(() => {
      draftTimers.delete(threadId)
      const latest = drafts.get(threadId)
      if (latest !== undefined && latest !== draft) sendDraft(threadId, latest)
    }, DRAFT_EVERY)
    draftTimers.set(threadId, timer)
    notify({ threadId, draft })
  }

  /** Once a draft is saved or its turn is over, the rest of it isn't news. */
  function dropDraftTimer(threadId: string): void {
    clearTimeout(draftTimers.get(threadId))
    draftTimers.delete(threadId)
  }

  /** Uses the CLI's title, unless the thread already has a better one than its first message. */
  function improveTitle(threadId: string, title: string): void {
    const current = db.getState().threads.find((thread) => thread.id === threadId)?.title
    if (current === titleFrom(db.getMessages(threadId)[0]?.text ?? '')) db.renameThread(threadId, title)
  }

  function saveReply(threadId: string, text: string): void {
    db.addMessage(threadId, 'assistant', text)
    dropDraftTimer(threadId)
    drafts.set(threadId, '')
    notify({ threadId })
  }

  function ask(threadId: string, request: Omit<Approval, 'id'>, signal: AbortSignal): Promise<Answer> {
    return new Promise((resolve) => {
      const id = randomUUID()
      const answer = (answer: Answer) => {
        const waiting = approvals.get(threadId) ?? []
        approvals.set(threadId, waiting.filter((other) => other.id !== id))
        resolve(answer)
        notify({ threadId })
      }
      if (signal.aborted) return resolve('deny')
      signal.addEventListener('abort', () => answer('deny'), { once: true })
      approvals.set(threadId, [...(approvals.get(threadId) ?? []), { ...request, id, answer }])
      notify({ threadId })
    })
  }

  /** Has another agent do a task in a new thread, and waits for its reply. `stop` is the asking turn's, and `call` aborts if the agent cancels only this. */
  async function delegate(threadId: string, groupId: string, turn: Pick<Turn, 'access' | keyof ModelSettings>, stop: AbortController, task: Task, call: AbortSignal): Promise<string> {
    const checkTurn = () => {
      if (stop.signal.aborted || stops.get(threadId) !== stop) throw new Error('This turn is over.')
      if (call.aborted) throw new Error('This task was cancelled.')
    }
    // One that was cancelled takes a moment to save what it wrote.
    for (let last = delegated.get(threadId); last?.call.aborted; last = delegated.get(threadId)) await last.ended
    checkTurn()
    // They'd undo each other's work in the same folder.
    if (delegated.has(threadId)) throw new Error('Another agent is still working for you. Wait for its reply first.')
    let end!: () => void
    const waiting = { childId: null as string | null, call, ended: new Promise<void>((resolve) => (end = resolve)) }
    delegated.set(threadId, waiting)
    const stopChild = () => stops.get(waiting.childId ?? '')?.abort()
    call.addEventListener('abort', stopChild, { once: true })
    try {
      const model = await pickModel(task, turn, getModels)
      checkTurn()
      const childId = db.createThread(groupId, null, threadId)
      db.setAccess(childId, turn.access)
      waiting.childId = childId
      const done = send(childId, task.task, { cli: task.agent, model, effort: turn.effort })
      const { signal } = stops.get(childId)!
      await done
      const last = db.getMessages(childId).at(-1)
      const reply = last?.role === 'assistant' ? last.text : null
      const problem = call.aborted ? 'This task was cancelled.' : signal.aborted ? 'The user stopped it.' : errors.get(childId)
      if (problem) throw new Error([problem, reply && `The last it said was:\n\n${reply}`].filter(Boolean).join(' '))
      return reply ?? 'It finished without a reply.'
    } finally {
      call.removeEventListener('abort', stopChild)
      delegated.delete(threadId)
      end()
    }
  }

  async function work(
    threadId: string,
    { group, parentId }: { group: Group; parentId: string | null },
    turn: Pick<Turn, 'message' | 'images' | 'history' | 'sessionId' | 'cost' | 'access' | 'permissions' | keyof ModelSettings>,
  ): Promise<void> {
    const stop = new AbortController()
    /** The turn's steps so far, by the CLI's own names for them. */
    const steps = new Map<string, number>()
    stops.set(threadId, stop)
    /** Nothing would hear the reply anymore. */
    const stopDelegated = () => stops.get(delegated.get(threadId)?.childId ?? '')?.abort()
    stop.signal.addEventListener('abort', stopDelegated, { once: true })
    try {
      const open = getPlaces().filter((place) => isFor(group, place))
      const last = db.getStudio(group.id)
      // Nothing says which of several local files with the same name is meant, even if one was used before.
      let window = open.length === 1 ? open[0] : undefined
      // Local files only have a name to go by, so this could be another file.
      if (window?.placeId === null && last !== null && window.studioId !== last) {
        const request = { title: `Use the ${window.name} that's open in Studio now?`, detail: REOPENED, always: null }
        if ((await ask(threadId, request, stop.signal)) !== 'allow') window = undefined
        if (stop.signal.aborted) return
      }
      if (window && window.studioId !== last) db.setStudio(group.id, window.studioId)
      // A local file's window can't change during a turn.
      const getPlace = () => getPlaces().find((place) => isFor(group, place) && (place.placeId !== null || place.studioId === window?.studioId)) ?? null
      if (window) {
        threadPlaces.set(threadId, getPlace)
        notify({ threadId })
      }
      const start = () => runTurn({
        ...turn,
        folder: group.folder,
        getPlace,
        stop: stop.signal,
        getBlender,
        takeBlender: () => {
          // Not once it's over, when nothing would give it back.
          if (stops.get(threadId) !== stop) return false
          // The thread that gave it the task only waits meanwhile.
          if (parentId !== null && blenderUser === parentId && delegated.get(parentId)?.childId === threadId) return true
          if (blenderUser === undefined) {
            blenderUser = threadId
            notify({ threadId })
          }
          return blenderUser === threadId
        },
        // Tasks aren't passed on, or agents could keep starting each other.
        delegate: parentId === null ? (task, signal) => delegate(threadId, group.id, turn, stop, task, signal) : null,
        onStudio: () => {
          if (stops.get(threadId) !== stop || studioUsers.has(threadId)) return
          studioUsers.add(threadId)
          notify({ threadId })
        },
        onSession: (id) => db.setSession(threadId, id),
        onDelta: (text) => setDraft(threadId, drafts.get(threadId) + text),
        onText: (text) => saveReply(threadId, text),
        onStep: (key, report) => {
          const id = steps.get(key)
          const short = shorten(report)
          const step = id === undefined ? db.addStep(threadId, short) : db.updateStep(id, short)
          steps.set(key, step.id)
          notify({ threadId, step })
        },
        onApproval: (request, signal) => ask(threadId, request, AbortSignal.any([signal, stop.signal])),
        onChange: (change) => {
          db.addChange(threadId, change)
          notify({ threadId })
        },
        onUsage: (cost, context) => db.setUsage(threadId, cost, context),
        onPermission: (permission) => db.addPermission(threadId, permission),
        onTitle: (title) => improveTitle(threadId, title),
      })
      try {
        await start()
      } catch (error) {
        if (!(error instanceof LostSession) || stop.signal.aborted) throw error
        db.dropSession(threadId)
        turn = { ...turn, sessionId: null, cost: null, history: getHistory(threadId, true) }
        await start()
      }
    } catch (error) {
      // CLIs report being stopped as a failure.
      if (!stop.signal.aborted) errors.set(threadId, error instanceof Error ? error.message : String(error))
    } finally {
      stopDelegated()
      try {
        // Keep what was written before it failed or was stopped.
        const draft = drafts.get(threadId)
        if (draft) saveReply(threadId, draft)
        db.stopSteps(threadId)
        // It may have ended before the session got the history, so the next message sends it again.
        if (turn.sessionId === null && turn.history !== null && !hasResponse(threadId)) db.dropSession(threadId)
        db.setWorked(threadId, Date.now() - started.get(threadId)!)
      } catch (error) {
        // The thread still has to end, or nothing could use it or Blender again.
        errors.set(threadId, `The last of this turn couldn't be saved. ${error instanceof Error ? error.message : String(error)}`)
      }
      if (blenderUser === threadId) blenderUser = undefined
      threadPlaces.delete(threadId)
      studioUsers.delete(threadId)
      stops.delete(threadId)
      dropDraftTimer(threadId)
      drafts.delete(threadId)
      started.delete(threadId)
      approvals.delete(threadId)
      notify({ threadId })
    }
  }

  /** Resolves once the reply is saved, or the turn ended without one. */
  function send(threadId: string, text: string, { cli, model, effort }: ModelSettings, images: Image[] = [], attached: string[] = []): Promise<void> {
    const message = text.trim()
    if (!message && images.length === 0) throw new Error('A message is required.')
    if (drafts.has(threadId)) throw new Error('This thread is still working.')
    const { groups, threads } = db.getState()
    const thread = threads.find((thread) => thread.id === threadId)
    const group = groups.find((group) => group.id === thread?.groupId)
    if (!thread || !group) throw new Error('That thread no longer exists.')
    // Windows would blame the CLI's program for this.
    if (!isFolder(group.folder)) throw new Error(`This group's folder is missing: ${group.folder}`)
    const switching = thread.cli !== cli
    const sessionId = switching ? null : thread.sessionId
    if (attached.includes(threadId)) throw new Error("A thread can't be attached to itself.")
    const before = db.getMessages(threadId)
    // The session may not have got the ones from a turn that ended without a reply.
    const unanswered = sessionId === null ? [] : before.slice(before.findLastIndex(({ role }) => role === 'assistant') + 1)
    const history = joinParts([
      sessionId === null ? getHistory(threadId) : null,
      describeAttached([...unanswered, { id: Infinity, threads: attached }]),
    ])

    // Saving only some of it would look like it failed, and trying again would repeat the message.
    const permissions = db.together(() => {
      if (switching) db.setCli(threadId, cli)
      db.addMessage(threadId, 'user', message, images, cli, attached)
      if (thread.title === NEW_THREAD) db.renameThread(threadId, titleFrom(message))
      if (thread.settledAt !== null) db.setSettled(threadId, false)
      return db.getPermissions(threadId)
    })
    errors.delete(threadId)
    started.set(threadId, Date.now())
    setDraft(threadId, '')
    notify({ threadId })
    const turn = work(threadId, { group, parentId: thread.parentId }, {
      message,
      images,
      history,
      sessionId,
      cost: switching || thread.cost === null ? null : thread.cost - thread.earlierCost,
      access: thread.access,
      permissions,
      cli,
      model,
      effort,
    })
    running.add(turn)
    void turn.finally(() => running.delete(turn))
    return turn
  }

  return {
    /** Replaces the database's own, which doesn't know what's working. */
    getState: (): Omit<State, 'open' | 'blenderOpen' | 'updates' | 'appUpdate'> => ({
      ...db.getState(),
      working: Object.fromEntries(started),
      needsYou: [...approvals].filter(([, waiting]) => waiting.length > 0).map(([threadId]) => threadId),
      inStudio: Object.fromEntries(
        [...threadPlaces].flatMap(([threadId, getPlace]) => {
          const place = getPlace()
          return place ? [[threadId, place.studioId]] : []
        }),
      ),
      usingStudio: [...studioUsers],
      usingBlender: blenderUser ?? null,
    }),

    getConversation: (threadId: string): Conversation => ({
      messages: db.getMessages(threadId),
      steps: db.getSteps(threadId),
      draft: drafts.get(threadId) ?? null,
      // The window can't be sent functions.
      approvals: (approvals.get(threadId) ?? []).map(({ answer: _, ...approval }) => approval),
      error: errors.get(threadId) ?? null,
    }),

    /** Starts a thread that continues this one, with the same access. What was said is only read once it gets a message. */
    handOff(threadId: string): string {
      const thread = db.getState().threads.find((thread) => thread.id === threadId)
      if (!thread) throw new Error('That thread no longer exists.')
      if (db.getMessages(threadId).length === 0) throw new Error("There's nothing to hand off yet.")
      return db.together(() => {
        const id = db.createThread(thread.groupId, threadId)
        db.setAccess(id, thread.access)
        return id
      })
    },

    /** Does nothing if the thread isn't working. */
    stopTurn: (threadId: string): void => stops.get(threadId)?.abort(),

    /** Resolves once every turn has ended and saved what was written so far. */
    async stopAll(): Promise<void> {
      for (const stop of stops.values()) stop.abort()
      await Promise.allSettled(running)
    },

    /** Replaces the database's own, which doesn't know what's working. */
    setSettled(threadId: string, settled: boolean): void {
      if (settled && drafts.has(threadId)) throw new Error('Stop this thread before settling it.')
      db.setSettled(threadId, settled)
    },

    /** Replaces the database's own, which doesn't know what's working. */
    setAccess(threadId: string, access: Access): void {
      if (!ACCESS.includes(access)) throw new Error("That isn't a kind of access.")
      if (drafts.has(threadId)) throw new Error('Stop this thread before changing its access.')
      db.setAccess(threadId, access)
    },

    /** Points a group at where its folder is now. */
    setFolder(groupId: string, folder: string): void {
      if (!isFolder(folder)) throw new Error("That folder doesn't exist.")
      if (db.getState().threads.some((thread) => thread.groupId === groupId && drafts.has(thread.id))) {
        throw new Error("Stop this group's threads before changing its folder.")
      }
      const other = findByFolder(db.getState().groups.filter((group) => group.id !== groupId), folder)
      if (other) throw new Error(`That folder already has a group: ${other.name}`)
      db.setFolder(groupId, folder)
    },

    /** Does nothing if it was already answered or the turn has ended. */
    answerApproval(threadId: string, approvalId: string, answer: Answer): void {
      if (!['allow', 'always', 'deny'].includes(answer)) throw new Error("That isn't an answer.")
      approvals.get(threadId)?.find((approval) => approval.id === approvalId)?.answer(answer)
    },

    /** Returns once the message is saved. The reply arrives through `notify`. */
    sendMessage: (threadId: string, text: string, settings: ModelSettings, images: Image[] = [], attached: string[] = []): void => void send(threadId, text, settings, images, attached).catch(() => {}),
  }
}

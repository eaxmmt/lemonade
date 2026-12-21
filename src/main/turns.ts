import type { Conversation, ModelSettings, TurnEvent } from '../shared.ts'
import type { Turn } from './claude.ts'
import type { Db } from './db.ts'

/** Keeps track of which threads are working, and saves what their agents say. */
export function createTurns(db: Db, runTurn: (turn: Turn) => Promise<void>, notify: (event: TurnEvent) => void) {
  /** The unfinished text of each working thread. */
  const drafts = new Map<string, string>()
  /** Why each thread's last turn failed. */
  const errors = new Map<string, string>()

  function setDraft(threadId: string, draft: string): void {
    drafts.set(threadId, draft)
    notify({ threadId, draft })
  }

  function saveReply(threadId: string, text: string): void {
    db.addMessage(threadId, 'assistant', text)
    drafts.set(threadId, '')
    notify({ threadId })
  }

  async function work(
    threadId: string,
    turn: Pick<Turn, 'folder' | 'message' | 'sessionId' | keyof ModelSettings>,
  ): Promise<void> {
    try {
      await runTurn({
        ...turn,
        onSession: (id) => db.setSession(threadId, id),
        onDelta: (text) => setDraft(threadId, drafts.get(threadId) + text),
        onText: (text) => saveReply(threadId, text),
      })
    } catch (error) {
      errors.set(threadId, error instanceof Error ? error.message : String(error))
      // Keep what was written before it failed.
      const draft = drafts.get(threadId)
      if (draft) saveReply(threadId, draft)
    } finally {
      drafts.delete(threadId)
      notify({ threadId })
    }
  }

  return {
    getConversation: (threadId: string): Conversation => ({
      messages: db.getMessages(threadId),
      draft: drafts.get(threadId) ?? null,
      error: errors.get(threadId) ?? null,
    }),

    /** Returns once the message is saved. The reply arrives through `notify`. */
    sendMessage(threadId: string, text: string, { model, effort }: ModelSettings): void {
      const message = text.trim()
      if (!message) throw new Error('A message is required.')
      if (drafts.has(threadId)) throw new Error('This thread is still working.')
      const { groups, threads } = db.getState()
      const thread = threads.find((thread) => thread.id === threadId)
      const group = groups.find((group) => group.id === thread?.groupId)
      if (!thread || !group) throw new Error('That thread no longer exists.')

      db.addMessage(threadId, 'user', message)
      if (thread.settledAt !== null) db.setSettled(threadId, false)
      errors.delete(threadId)
      setDraft(threadId, '')
      notify({ threadId })
      void work(threadId, { folder: group.folder, message, sessionId: thread.sessionId, model, effort })
    },
  }
}

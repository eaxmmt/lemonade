import type { Change, Message } from '../shared.ts'

/** Enough for a long conversation, without filling a new session's context with it. */
const LIMIT = 60_000

/**
 * What was said before, for an agent whose own session doesn't have it. Null if nothing was. The newest messages
 * stay when it's too long.
 */
export function describeHistory(messages: Message[], changes: Pick<Change, 'file'>[]): string | null {
  if (messages.length === 0) return null
  const kept: string[] = []
  let room = LIMIT
  for (const { role, text, images } of messages.toReversed()) {
    const attached = images.length > 0 ? `[${images.length === 1 ? 'An image' : `${images.length} images`} you can't see]` : ''
    const said = [attached, text].filter(Boolean).join('\n')
    // The end of a message says more about where things stand than its start. Agents can't read half an emoji.
    const part = said.length > room ? `[…]${said.slice(-room).toWellFormed()}` : said
    kept.unshift(`${role === 'user' ? 'User' : 'Agent'}:\n${part}`)
    room -= said.length
    if (room <= 0) break
  }
  const missing = messages.length - kept.length
  const files = [...new Set(changes.map(({ file }) => file))]
  return [
    "This conversation started with another agent, and you're taking over. Below is what was said so far, for context. Only what follows it is new. Look at the files themselves before relying on what it says about them.",
    `<earlier_conversation>\n${missing > 0 ? `[Left out: ${missing} older]\n\n` : ''}${kept.join('\n\n')}\n</earlier_conversation>`,
    ...(files.length > 0 ? [`Edited so far:\n${files.slice(-100).map((file) => `- ${file}`).join('\n')}`] : []),
  ].join('\n\n')
}

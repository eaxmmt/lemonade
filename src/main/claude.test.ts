import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readTurn } from './claude.ts'

/** Feeds messages through a turn and returns what it reported, in order. */
async function read(...messages: object[]): Promise<string[][]> {
  const calls: string[][] = []
  async function* stream() {
    yield* messages as SDKMessage[]
  }
  await readTurn(stream(), {
    folder: '',
    message: '',
    sessionId: null,
    model: '',
    effort: 'low',
    onSession: (id) => calls.push(['session', id]),
    onDelta: (text) => calls.push(['delta', text]),
    onText: (text) => calls.push(['text', text]),
  })
  return calls
}

const init = { type: 'system', subtype: 'init', session_id: 'session-1' }
const done = { type: 'result', subtype: 'success', is_error: false, result: 'Hello' }
const delta = (text: string, parent: string | null = null) => ({
  type: 'stream_event',
  parent_tool_use_id: parent,
  event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
})
const reply = (text: string, parent: string | null = null) => ({
  type: 'assistant',
  parent_tool_use_id: parent,
  message: { content: [{ type: 'text', text }] },
})

test('a turn reports its session, then text as it streams and once finished', async () => {
  assert.deepEqual(await read(init, delta('Hel'), delta('lo'), reply('Hello'), done), [
    ['session', 'session-1'],
    ['delta', 'Hel'],
    ['delta', 'lo'],
    ['text', 'Hello'],
  ])
})

test("a subagent's text stays out of the conversation", async () => {
  assert.deepEqual(await read(delta('Looking', 'tool-1'), reply('Looking', 'tool-1'), done), [])
})

test('a failed turn rejects with the reason, and saves no error as a reply', async () => {
  const limit = { ...done, is_error: true, result: 'Usage limit reached' }
  await assert.rejects(read(init, limit), /Usage limit reached/)
  const early = { type: 'result', subtype: 'error_during_execution', errors: ['No conversation found'] }
  await assert.rejects(read(early), /No conversation found/)
  assert.deepEqual(await read({ ...reply('Usage limit reached'), error: 'rate_limit' }), [])
})

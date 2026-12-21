import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readClaude, readCodex } from './logs.ts'

const timestamp = '2026-12-16T00:56:20.301Z'
const log = (...lines: unknown[]) => Buffer.from(lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n'))

test("reads Claude Code's replies, with advice from other models", () => {
  const usage = {
    input_tokens: 2,
    cache_creation_input_tokens: 30,
    cache_read_input_tokens: 400,
    output_tokens: 5,
    cache_creation: { ephemeral_1h_input_tokens: 20 },
    iterations: [
      { type: 'message', input_tokens: 2 },
      { type: 'advisor_message', model: 'claude-fable-5-2', input_tokens: 7, output_tokens: 1 },
    ],
  }
  const reply = (model: string) => ({ type: 'assistant', timestamp, requestId: 'r', sessionId: 's', message: { id: 'm', model, usage } })
  const requests = readClaude(
    log(reply('claude-opus-5-5[1m]'), reply('<synthetic>'), { type: 'user', usage: 'text' }, '{"type":"assistant","message":{"usage":{'),
  )
  assert.deepEqual(requests, [
    {
      key: 'm/r/0',
      session: 's',
      at: Date.parse(timestamp),
      model: 'claude-opus-5-5',
      tokens: { input: 2, cacheRead: 400, cacheWrite: 30, output: 5 },
      hourLong: 20,
      fast: false,
    },
    {
      key: 'm/r/2',
      session: 's',
      at: Date.parse(timestamp),
      model: 'claude-fable-5-2',
      tokens: { input: 7, cacheRead: 0, cacheWrite: 0, output: 1 },
      hourLong: 0,
      fast: false,
    },
  ])
  assert.equal(readClaude(log(reply('claude-haiku-4-5-20251001')))[0]!.model, 'claude-haiku-4-5')
})

test('an odd record is left out, and the others still count', () => {
  const reply = (message: object, more = {}) => ({ type: 'assistant', timestamp, requestId: 'r', sessionId: 's', message: { id: 'm', model: 'claude-opus-5-5', usage: { input_tokens: 1 }, ...message }, ...more })
  const odd = [null, 5, reply({ model: 5 }), reply({ usage: { input_tokens: 'many' } }), reply({ usage: { output_tokens: -1 } }), reply({}, { timestamp: 'today' }), reply({ usage: { iterations: 1 } })]
  // The last is only odd in what Lemonade can do without.
  assert.equal(readClaude(log(...odd.map((line) => (line === null ? 'null "usage":' : line)), 'null', reply({}))).length, 2)

  const record = (usage: object) => ({ timestamp, type: 'token_usage_record', payload: { response_id: 'a', usage } })
  const requests = readCodex(log({ type: 'turn_context', payload: { model: 'gpt-6-sol' } }, record({ input_tokens: 5 }), record({ input_tokens: 5, output_tokens: 1 })))
  assert.deepEqual(requests.map(({ tokens }) => tokens.output), [1])
})

test('counts each Codex request once', () => {
  const turn = (model: string) => ({ timestamp, type: 'turn_context', payload: { model } })
  const count = (total: number, last: number) => ({
    timestamp,
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: {
        total_token_usage: { input_tokens: total, output_tokens: 1 },
        last_token_usage: { input_tokens: last, cached_input_tokens: 4, output_tokens: 1 },
      },
    },
  })
  const requests = readCodex(
    log(
      { timestamp, type: 'session_meta', payload: { id: 's' } },
      turn('gpt-6.2-sol'),
      count(10, 10),
      count(10, 10),
      count(30, 20),
      turn('gpt-6.3-astra'),
      { timestamp, type: 'event_msg', payload: { type: 'thread_settings_applied', thread_settings: { service_tier: 'priority' } } },
      { timestamp, type: 'token_usage_record', payload: { response_id: 'a', usage: { input_tokens: 50, output_tokens: 1 } } },
      count(80, 50),
    ),
  )
  assert.deepEqual(
    requests.map(({ session, model, tokens, fast }) => [session, model, tokens.input, fast]),
    [
      ['s', 'gpt-6.2-sol', 6, false],
      ['s', 'gpt-6.2-sol', 16, false],
      ['s', 'gpt-6.3-astra', 50, true],
    ],
  )
})

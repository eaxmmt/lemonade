import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { readLog, readReply, summarize } from './history.ts'

const now = new Date(2026, 11, 20, 21, 30).getTime()

function line(id: string, { model = 'claude-haiku-5-5', session = 's1', at = now, usage = {} } = {}): string {
  const all = { input_tokens: 1246, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 680, ...usage }
  const message = { id, model, usage: all }
  return JSON.stringify({ type: 'assistant', sessionId: session, timestamp: new Date(at).toISOString(), message })
}

const total = (amounts: object) => Object.values(amounts).reduce((a, b) => a + b, 0)

test("a reply's cost matches what Claude Code says it cost", () => {
  // From a real session: Claude Code said $0.00812937.
  const usage = {
    cache_read_input_tokens: 68657,
    cache_creation_input_tokens: 34891,
    cache_creation: { ephemeral_1h_input_tokens: 34891, ephemeral_5m_input_tokens: 0 },
    output_tokens_details: { thinking_tokens: 226 },
  }
  // Those were several replies, each short enough for the lower price.
  const third = Object.fromEntries(['cache_read_input_tokens', 'cache_creation_input_tokens'].map((key) => [key, 0]))
  const costs = [
    readReply(line('a', { usage: { ...third, output_tokens_details: { thinking_tokens: 226 } } })),
    readReply(line('b', { usage: { ...usage, cache_creation_input_tokens: 0, cache_creation: {}, input_tokens: 0, output_tokens: 0, output_tokens_details: {} } })),
    readReply(line('c', { usage: { ...usage, cache_read_input_tokens: 0, input_tokens: 0, output_tokens: 0, output_tokens_details: {} } })),
  ].map((reply) => total(reply!.cost!))
  assert.equal(total(costs).toFixed(8), '0.00812937')
})

test('ignores what is not a reply, and says when a price is unknown', () => {
  assert.equal(readReply('{"type":"assistant","message":{"usage":{'), null)
  assert.equal(readReply(line('a').replace('"type":"assistant"', '"type":"user","was":"assistant"')), null)
  assert.equal(readReply(line('a', { model: '<synthetic>' })), null)
  assert.equal(readReply(line('a', { model: 'claude-new-9' }))?.cost, null)
  assert.equal(readReply(line('a', { model: 'claude-haiku-4-5-20251001' }))?.model, 'claude-haiku-4-5')
})

test('reads every reply in a log, however its pieces fall', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const file = path.join(dir, 'log.jsonl')
  // Pieces can end inside a character, and the last line may have no end yet.
  writeFileSync(file, [line('é1'), '{"type":"user"}', line('é2'), line('é3')].join('\n'))
  for (const size of [1, 7, 100_000]) assert.deepEqual((await readLog(file, size)).map(({ id }) => id), ['é1', 'é2', 'é3'])
})

test('counts each reply once, in its hour, for the last 24 hours only', () => {
  const hour = 60 * 60_000
  const replies = [
    line('a', { usage: { output_tokens: 1 } }),
    line('a'),
    line('a', { session: 'branch' }),
    line('b', { at: now - 2 * hour, session: 's2', model: 'claude-opus-5-5' }),
    line('c', { at: now - 25 * hour, session: 's3' }),
  ].map((text) => readReply(text)!)
  const { sessions, models, hours } = summarize(replies, now)
  assert.equal(sessions, 2)
  assert.deepEqual(models.map(({ model, tokens }) => [model, total(tokens)]), [['claude-haiku-5-5', 1926], ['claude-opus-5-5', 1926]])
  assert.equal(hours.length, 24)
  assert.equal(new Date(hours.at(-1)!.start).getHours(), 21)
  assert.deepEqual(hours.map(({ tokens }) => tokens).filter(Boolean), [1926, 1926])
  assert.equal(hours.at(-3)!.tokens, 1926)
})

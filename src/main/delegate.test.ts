import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentModel } from '../shared.ts'
import { DELEGATE_SERVER, delegateTools, pickModel, type Task } from './delegate.ts'
import type { OwnServer } from './servers.ts'

test('a task is checked before it is given out', async () => {
  const tasks: Task[] = []
  const { servers } = delegateTools(async (task) => (tasks.push(task), 'Done'))!
  const { signal } = new AbortController()
  const call = (tool: string, input: Record<string, unknown>) => (servers[DELEGATE_SERVER] as OwnServer).call(tool, input, signal)
  assert.deepEqual(await call('delegate', { agent: 'codex', task: 'Review it', model: ' ' }), { text: 'Done' })
  await assert.rejects(call('delegate', { agent: 'toString', task: 'x' }), /has to be one of/)
  await assert.rejects(call('delegate', { agent: 'codex', task: ' ' }), /required/)
  await assert.rejects(call('other', {}), /no tool/)
  assert.deepEqual(tasks, [{ agent: 'codex', task: 'Review it', model: null }])
  assert.equal(delegateTools(null), null)
})

test("a task's model goes by its name or ID, or is the best one", async () => {
  const model = (id: string, name: string, older = false): AgentModel => ({ id, name, older })
  const offered = {
    claude: [model('claude-opus-5-6', 'Opus 5.6')],
    codex: [],
    antigravity: [model('claude-opus-5-6', 'Claude Opus 5.6'), model('gemini-3', 'Gemini 3', true), model('gemini-4-neon', 'Gemini 4 Neon')],
  }
  const pick = (agent: Task['agent'], name: string | null) => pickModel({ agent, model: name, task: '' }, { cli: 'claude', model: 'claude-haiku-5-5' }, async (agent) => offered[agent])
  assert.equal(await pick('claude', null), 'claude-haiku-5-5')
  for (const name of ['Claude Opus 5.6', 'opus 5.6', 'claude-opus-5-6']) assert.equal(await pick('claude', name), 'claude-opus-5-6')
  assert.equal(await pick('antigravity', null), 'gemini-4-neon')
  await assert.rejects(pick('antigravity', 'Opus 5.6'), /It has Gemini 3, Gemini 4 Neon/)
  await assert.rejects(pick('codex', null), /sign in/)
})

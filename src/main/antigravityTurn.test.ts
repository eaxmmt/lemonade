import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import type { Access, Answer, Approval, Change, Place } from '../shared.ts'
import { answerPermissions, findStarters, runAntigravityTurn, type openAntigravity } from './antigravityTurn.ts'
import type { Turn } from './claude.ts'
import { blenderTools } from './blender.ts'
import { delegateTools } from './delegate.ts'
import { robloxTools } from './roblox.ts'
import type { StepReport } from './steps.ts'

const root = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
mkdirSync(path.join(root, 'plain'))
after(() => rmSync(root, { recursive: true, force: true }))
const obby: Place = { placeId: '1', name: 'Obby', studioId: 'mine' }
const signal = new AbortController().signal

/** Answers Antigravity as a thread would, with the user always giving `answer`. */
function thread(answer: Answer, { permissions = [] as string[], access = 'ask' as Access } = {}) {
  const asked: Omit<Approval, 'id'>[] = []
  const saved: string[] = []
  const refused = new Map<string, string>()
  const reply = answerPermissions(
    { folder: 'C:\\obby', access, skills: { folder: 'C:\\skills', about: '' }, getPlace: () => obby, takeBlender: () => true, onStudio: () => {}, permissions, onApproval: async (request) => (asked.push(request), answer), onPermission: (permission) => saved.push(permission) },
    [robloxTools(obby)!, blenderTools(() => async () => ({ text: '' }), 'C:\\obby')!, delegateTools(async () => '')!],
    refused,
    () => 'C:\\notes\\session',
  )
  return { asked, saved, refused, use: (name: string, rawInput: object = {}) => reply({ name, rawInput }, signal) }
}

test('commands and edits ask, except plain reads and what is always allowed', async () => {
  const first = thread('always')
  assert.equal(await first.use('run_command', { CommandLine: 'ls' }), true)
  assert.equal(await first.use('read_file', { Path: 'C:\\obby\\a.lua' }), true)
  assert.equal(await first.use('write_file', { Path: 'C:\\notes\\session\\plan.md', Content: '' }), true)
  assert.equal(first.asked.length, 0)
  assert.equal(await first.use('run_command', { CommandLine: 'npm test' }), true)
  assert.equal(await first.use('edit_file', { Path: 'C:\\obby\\a.lua', Target: 'a', Replacement: 'b' }), true)
  assert.match(first.asked[1]!.detail, /a\.lua\n\n- a\n\+ b/)

  const next = thread('deny', { permissions: first.saved })
  assert.equal(await next.use('run_command', { CommandLine: 'npm test' }), true)
  assert.equal(await next.use('run_command', { CommandLine: 'npm test; rm a' }), false)
  assert.equal(await next.use('write_file', { Path: 'C:\\obby\\b.lua', Content: '' }), true)
  for (const Path of ['C:\\other\\b.lua', 'C:\\obby\\..\\b.lua', 'C:\\obby\\.agents\\hooks.json', 'C:\\obby\\.git\\config']) {
    assert.equal(await next.use('write_file', { Path, Content: '' }), false, Path)
    assert.equal(next.asked.at(-1)?.always, null)
  }
  assert.equal(await next.use('read_file', { Path: 'C:\\Windows\\win.ini' }), false)
  assert.equal(await next.use('read_file', { Path: 'C:\\skills\\a\\SKILL.md' }), true)
  assert.equal(await next.use('write_file', { Path: 'C:\\skills\\a\\SKILL.md', Content: '' }), false)
  assert.equal(await next.use('something_new'), false)
})

test('looking at the scene in Blender skips asking, and scripts can always be allowed', async () => {
  const { use, asked, saved } = thread('always')
  assert.equal(await use('mcp_lemonade_blender_look'), true)
  assert.equal(asked.length, 0)
  for (let time = 0; time < 2; time++) assert.equal(await use('mcp_lemonade_blender_run_script', { code: 'x' }), true)
  assert.deepEqual([asked.length, asked[0]!.detail, asked[0]!.always, saved.length], [1, 'x', "Blender's run_script", 1])
})

test('a command is judged by the folder it runs in, not only by its text', async () => {
  const first = thread('always')
  assert.equal(await first.use('run_command', { CommandLine: 'cat a.lua', Cwd: 'C:\\obby\\src' }), true)
  assert.equal(await first.use('run_command', { CommandLine: 'cat a.lua', Cwd: '/C:/obby/src' }), true)
  assert.equal(first.asked.length, 0)
  assert.equal(await first.use('run_command', { CommandLine: 'npm test', Cwd: 'C:\\obby' }), true)

  const next = thread('deny', { permissions: first.saved })
  assert.equal(await next.use('run_command', { CommandLine: 'npm test' }), true)
  for (const [CommandLine, Cwd] of [['npm test', 'C:\\other'], ['cat auth.json', 'C:\\Users\\me\\.codex'], ['ls', '..']]) {
    assert.equal(await next.use('run_command', { CommandLine, Cwd }), false, Cwd)
  }
  assert.deepEqual(next.asked.map(({ title }) => title.split(' in ')[1]), ['C:\\other', 'C:\\Users\\me\\.codex', 'C:\\'])
  assert.equal(await next.use('read_file', { Path: '/C:/obby/a.lua' }), true)
})

test('auto only allows edits in the folder, and full allows everything', async () => {
  const auto = thread('deny', { access: 'auto' })
  assert.equal(await auto.use('write_file', { Path: 'C:\\obby\\b.lua', Content: '' }), true)
  assert.equal(await auto.use('write_file', { Path: 'C:\\obby\\.agents\\hooks.json', Content: '' }), false)
  assert.equal(await auto.use('run_command', { CommandLine: 'npm test' }), false)
  const full = thread('deny', { access: 'full' })
  assert.equal(await full.use('run_command', { CommandLine: 'npm test' }), true)
  assert.equal(full.asked.length, 0)
})

test("calls to another place aren't put to the user, and are left for the gate to refuse", async () => {
  const { use, asked, refused } = thread('allow')
  await use('mcp_Roblox_Studio_execute_luau', { studio_id: 'other', code: 'x' })
  assert.equal(asked.length, 0)
  assert.match(refused.get('mcp__Roblox_Studio__execute_luau')!, /studio_id is mine/)
  assert.equal(await use('mcp_Roblox_Studio_script_read', { studio_id: 'mine' }), true)
  assert.equal(asked.length, 0)
  await use('mcp_Roblox_Studio_execute_luau', { studio_id: 'mine', code: 'x' })
  assert.equal(asked[0]?.title, "Antigravity wants to use Studio's execute_luau")
})

test("finds a project's own hooks and servers, up to the top of its checkout", () => {
  const project = path.join(root, 'project')
  const folder = path.join(project, 'places', 'obby')
  mkdirSync(path.join(project, '.git'), { recursive: true })
  mkdirSync(folder, { recursive: true })
  mkdirSync(path.join(root, '.agents'))
  writeFileSync(path.join(root, '.agents', 'hooks.json'), '{}')
  assert.deepEqual(findStarters(folder), [])
  mkdirSync(path.join(project, '.agents', 'plugins'), { recursive: true })
  mkdirSync(path.join(folder, '.agent'))
  writeFileSync(path.join(folder, '.agent', 'mcp_config.json'), '{}')
  assert.deepEqual(findStarters(folder), [path.join(project, '.agents', 'plugins'), path.join(folder, '.agent', 'mcp_config.json')])
})

const session = { sessionId: 's', configOptions: [
  { id: 'model', currentValue: 'other', options: [{ value: 'gemini-4-neon' }] },
  { id: 'thought_level', currentValue: 'low', options: [{ value: 'low' }, { value: 'high' }] },
  { id: 'mode', currentValue: 'default', options: [{ value: 'default' }] },
] }

/** Runs a turn against a stand-in that says `updates` when it gets the message. */
async function run(updates: object[], more: Partial<Turn> = {}, fail?: string) {
  const sent: [string, any][] = []
  const seen = { texts: [] as string[], changes: [] as Omit<Change, 'id'>[], steps: [] as [string, StepReport][], usage: [] as unknown[], asked: 0, sent }
  const turn = {
    cli: 'antigravity', model: 'gemini-4-neon', effort: 'xhigh', folder: path.join(root, 'plain'), getPlace: () => null, getBlender: () => null, takeBlender: () => true, delegate: null,
    onStudio: () => {}, message: 'Hi', images: [], history: null, sessionId: null, cost: 1, access: 'ask', permissions: [], stop: signal, onSession: () => {}, onDelta: () => {},
    onText: (text) => seen.texts.push(text), onStep: (...step) => seen.steps.push(step), onApproval: async () => (seen.asked++, 'deny'), onChange: (change) => seen.changes.push(change),
    onUsage: (...usage) => seen.usage.push(...usage), onPermission: () => {}, onTitle: () => {}, ...more,
  } satisfies Turn as Turn
  const open: typeof openAntigravity = ({ onNotice }) => ({
    async request(method: string, params: any) {
      sent.push([method, params])
      if (fail && method.startsWith('session/')) throw new Error(fail)
      if (method !== 'session/prompt') return session
      for (const update of updates) onNotice('session/update', { sessionId: 's', update })
      return { stopReason: 'end_turn' }
    },
    notify: () => {}, drop: () => {}, failed: new Promise<never>(() => {}), close: async () => {}, stop: () => {},
  })
  await runAntigravityTurn(turn, open, path.join(root, 'home'))
  return seen
}
const text = (messageId: string, text: string) => ({ sessionUpdate: 'agent_message_chunk', messageId, content: { type: 'text', text } })
const used = (inputTokens: number) => ({ sessionUpdate: 'usage_update', used: 500, size: 1000, _meta: { antigravity: { turnUsage: { inputTokens, outputTokens: 0 } } } })

test('a turn picks the model and closest effort, and saves replies, edits and usage', async () => {
  const file = path.join(root, 'plain', 'a.lua')
  const diff = { type: 'diff', path: `/${file.replaceAll('\\', '/')}`, oldText: 'a\n', newText: 'b\n' }
  const edit = { sessionUpdate: 'tool_call_update', toolCallId: '1', status: 'completed', content: [diff] }
  const { texts, changes, usage, sent } = await run([text('1', 'Look'), text('1', 'ing'), used(100), edit, edit, text('2', '\n\nDone'), used(200)])
  assert.deepEqual(texts, ['Looking', 'Done'])
  assert.deepEqual(changes.map(({ file, added, removed }) => [file, added, removed]), [[file, 1, 1]])
  assert.deepEqual(sent.filter(([method]) => method === 'session/set_config_option').map(([, { value }]) => value), ['gemini-4-neon', 'high'])
  // Both requests are added to what the session cost before.
  assert.ok((usage[0] as number) > 1)
  assert.equal(usage[1], 50)
})

test('thoughts and tools are steps, put together from their updates', async () => {
  const think = (text: string) => ({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text } })
  const call = (toolCallId: string, more: object) => ({ sessionUpdate: 'tool_call', toolCallId, status: 'in_progress', ...more })
  const end = (toolCallId: string, status: string, text: string) => ({ sessionUpdate: 'tool_call_update', toolCallId, status, content: [{ type: 'content', content: { type: 'text', text } }] })
  const { steps, texts } = await run([
    think('**Plan'),
    think('ning**\nMore'),
    text('1', 'Looking'),
    call('c', { kind: 'execute', title: 'Tests', rawInput: { CommandLine: 'npm test' } }),
    end('c', 'failed', 'No tests'),
    call('r', { kind: 'read', title: 'Read', rawInput: { Path: path.join(root, 'plain', 'a.lua') } }),
    call('s', { kind: 'other', title: 'mcp_Roblox_Studio_script_read', rawInput: { studio_id: 'a' } }),
    { ...end('s', 'completed', 'print(1)'), title: 'mcp_Roblox_Studio_script_read' },
    think('Done now'),
  ])
  assert.deepEqual(texts, ['Looking'])
  assert.deepEqual(steps.map(([key, { kind, subject, state, output }]) => [key, kind, subject, state, output]), [
    ['thought 0', 'thinking', 'Planning', 'done', undefined],
    ['c', 'command', 'npm test', 'running', undefined],
    ['c', undefined, undefined, 'failed', 'No tests'],
    ['r', 'read', 'a.lua', 'running', undefined],
    ['s', 'tool', "Studio's script_read", 'running', undefined],
    ['s', undefined, undefined, 'done', 'print(1)'],
    ['thought 1', 'thinking', 'Done now', 'done', undefined],
  ])
})

test('Antigravity asks before it gives out a task, and shows it as one', async () => {
  const { asked, use } = thread('allow')
  assert.equal(await use('mcp_lemonade_threads_delegate', { agent: 'codex', task: 'Review it' }), true)
  assert.deepEqual([asked[0]!.title, asked[0]!.detail], ["Antigravity wants to use Lemonade's delegate", 'To codex\n\nReview it'])
  const { steps, sent } = await run([{ sessionUpdate: 'tool_call', toolCallId: 'd', status: 'in_progress', title: 'mcp_lemonade_threads_delegate', rawInput: { agent: 'codex', task: 'Review it' } }], { delegate: async () => '' })
  assert.deepEqual([steps[0]![1].kind, steps[0]![1].subject], ['agent', 'Review it'])
  assert.deepEqual(sent.find(([method]) => method === 'session/new')![1].mcpServers.map(({ name }: { name: string }) => name), ['lemonade_threads'])
})

test('failures that look like replies, and being signed out, fail the turn', async () => {
  await assert.rejects(run([text('1', '\n⚠ agent executor error: generating: Error 429, Message: Out of quota, Status: X, Details: []\n')]), /^Error: Out of quota$/)
  await assert.rejects(run([], {}, 'Authentication required'), /signed out/)
  await assert.rejects(run([], { model: 'gone' }), /Pick another/)
})

test("a project's own hooks don't run unless the user lets them", async () => {
  const folder = path.join(root, 'hooked')
  mkdirSync(path.join(folder, '.agents'), { recursive: true })
  writeFileSync(path.join(folder, '.agents', 'hooks.json'), '{}')
  await assert.rejects(run([], { folder }), /hooks/)
  assert.equal((await run([], { folder, onApproval: async () => 'allow' })).sent.at(-1)?.[0], 'session/prompt')
})

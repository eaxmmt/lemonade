import type { PermissionUpdate, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import type { Answer } from '../shared.ts'
import { askUser, contextOptions, permissionOptions, readTurn, refuse, inParts } from './claude.ts'

/** How full the context is. */
let getContext = async () => 9.4

/** Feeds messages through a turn and returns what it reported, in order. */
async function read(...messages: object[]): Promise<string[][]> {
  const calls: string[][] = []
  async function* stream() {
    yield* messages as SDKMessage[]
  }
  await readTurn(stream(), {
    folder: '',
    getPlace: () => null,
    isBlenderOpen: () => false,
    takeBlender: () => true,
    onStudio: () => {},
    message: '',
    history: null,
    images: [],
    sessionId: null,
  cost: null,
  cli: 'claude',
    model: '',
    effort: 'low',
    access: 'ask',
    permissions: [],
    stop: new AbortController().signal,
    onSession: (id) => calls.push(['session', id]),
    onDelta: (text) => calls.push(['delta', text]),
    onText: (text) => calls.push(['text', text]),
    onStep: (key, { kind, subject, state, output }) => calls.push(['step', key, [kind, subject, state, output].filter(Boolean).join(' | ')]),
    onApproval: async () => 'deny',
    onChange: () => {},
    onUsage: (cost, context) => calls.push(['usage', `${cost} ${context}`]),
    onPermission: () => {},
    onTitle: () => {},
  }, getContext)
  return calls
}

const init = { type: 'system', subtype: 'init', session_id: 'session-1' }
const done = { type: 'result', subtype: 'success', is_error: false, result: 'Hello', total_cost_usd: 0.5 }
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
    ['usage', '0.5 9'],
  ])
})

test("thoughts and tools are steps, in order with the text, except a subagent's", async () => {
  const say = (content: object[], parent: string | null = null, type = 'assistant') => ({ type, uuid: 'm', parent_tool_use_id: parent, message: { content } })
  const use = (id: string, name: string, input: object) => ({ type: 'tool_use', id, name, input })
  const result = (id: string, content: unknown, is_error = false) => say([{ type: 'tool_result', tool_use_id: id, content, is_error }], null, 'user')
  assert.deepEqual(
    await read(
      say([{ type: 'thinking', thinking: '**Looking** around\nMore' }]),
      say([{ type: 'thinking', thinking: '' }]),
      reply('I will test'),
      say([use('1', 'Bash', { command: 'npm test' })]),
      say([use('2', 'Read', { file_path: 'x' })], '1'),
      result('1', '<tool_use_error>No tests</tool_use_error>', true),
      say([use('3', 'mcp__Roblox_Studio__script_read', { studio_id: 'a' })]),
      result('3', [{ type: 'text', text: 'print(1)' }, { type: 'image' }]),
      { ...say([], null, 'user'), message: { content: 'Hi' } },
      done,
    ),
    [
      ['step', 'm 0', 'thinking | Looking around | done'],
      ['text', 'I will test'],
      ['step', '1', 'command | npm test | running'],
      ['step', '1', 'failed | No tests'],
      ['step', '3', "tool | Studio's script_read | running"],
      ['step', '3', 'done | print(1)\n(an image)'],
      ['usage', '0.5 9'],
    ],
  )
})

test("a project's instructions reach Claude, but not its settings", (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  writeFileSync(path.join(folder, 'CLAUDE.md'), 'Use tabs.')
  const { systemPrompt, settingSources } = contextOptions(folder, [{ about: 'Studio is open.' }])
  assert.deepEqual(settingSources, ['user'])
  assert.match(systemPrompt.append, /Studio is open\.[^]*Use tabs\./)
})

test('images go to Claude before the text, which is left out when empty', async () => {
  const images = [{ type: 'image/png', data: new Uint8Array([1, 2, 3]) }]
  const content = async (message: string, history: string | null = null) => (await inParts({ message, images, history }).next()).value!.message.content
  const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AQID' } }
  assert.deepEqual(await content('What is this?'), [image, { type: 'text', text: 'What is this?' }])
  assert.deepEqual(await content(''), [image])
  assert.deepEqual(await content('', 'Before'), [{ type: 'text', text: 'Before' }, image])
})

test("a subagent's text stays out of the conversation", async () => {
  assert.deepEqual(await read(delta('Looking', 'tool-1'), reply('Looking', 'tool-1'), done), [['usage', '0.5 9']])
})

test("a turn still ends well when its usage isn't known", async (t) => {
  t.after(() => (getContext = async () => 9.4))
  getContext = () => Promise.reject(new Error('Closed'))
  assert.deepEqual(await read({ ...done, total_cost_usd: 0 }), [['usage', 'null null']])
})

test('a failed turn rejects with the reason, and saves no error as a reply', async () => {
  const limit = { ...done, is_error: true, result: 'Usage limit reached' }
  await assert.rejects(read(init, limit), /Usage limit reached/)
  const early = { type: 'result', subtype: 'error_during_execution', errors: ['No conversation found'] }
  await assert.rejects(read(early), /No conversation found/)
  assert.deepEqual(await read({ ...reply('Usage limit reached'), error: 'rate_limit' }), [])
})

test('approvals show exactly what would happen, and only Allow lets it', async () => {
  const signal = new AbortController().signal
  const ask = async (answer: Answer, tool: string, input: Record<string, unknown>) => {
    let detail = ''
    const canUseTool = askUser({ getPlace: () => null, onApproval: async (request) => ((detail = request.detail), answer), onPermission: () => {} })
    const result = await canUseTool(tool, input, { signal, toolUseID: 'tool-1', requestId: 'request-1' })
    return [result?.behavior, detail]
  }
  assert.deepEqual(await ask('allow', 'Bash', { command: 'npm test', description: 'Harmless' }), ['allow', 'npm test'])
  assert.deepEqual(await ask('deny', 'Edit', { file_path: 'a.lua', old_string: 'one\ntwo', new_string: 'three' }), [
    'deny',
    'a.lua\n\n- one\n- two\n+ three',
  ])
  const studio = 'mcp__Roblox_Studio__'
  assert.deepEqual(await ask('deny', `${studio}execute_luau`, { code: 'print(1)\nprint(2)', datamodel_type: 'Edit' }), [
    'deny',
    'Edit\n\nprint(1)\nprint(2)',
  ])
  const edits = [{ old_string: '', new_string: 'x' }, { old_string: 'a', new_string: 'b', replace_all: true }]
  assert.deepEqual(await ask('deny', `${studio}multi_edit`, { file_path: 'game.Jump', className: 'Script', edits }), [
    'deny',
    'game.Jump Script\n\n- \n+ x\n\n(every match)\n- a\n+ b',
  ])
  // Its place closed while the user was deciding.
  assert.equal((await ask('allow', `${studio}execute_luau`, { code: 'x', studio_id: 'a' }))[0], 'deny')
  assert.deepEqual(await ask('deny', 'mcp__studio__run', { code: 'x' }), ['deny', '{\n  "code": "x"\n}'])
})

test('Claude looks at the scene without asking, but not at files, and not while another thread has Blender', async () => {
  const decide = async (tool_input: object, free = true) => {
    const hook = refuse({ getPlace: () => null, takeBlender: () => free, onStudio: () => {} })
    const event = { hook_event_name: 'PreToolUse', tool_name: 'mcp__blender__look', tool_input } as unknown as Parameters<typeof hook>[0]
    const { hookSpecificOutput: output } = (await hook(event, undefined, { signal: new AbortController().signal })) as { hookSpecificOutput?: { permissionDecision?: string } }
    return output?.permissionDecision
  }
  assert.equal(await decide({ mode: 'camera' }), 'allow')
  assert.equal(await decide({ image: 'D:/a.png' }), undefined)
  assert.equal(await decide({}, false), 'deny')
})

/** Answers one request with "always", and returns what was offered, allowed now, and kept for later turns. */
async function always(suggestions: PermissionUpdate[], suppressAlwaysAllowRule = false) {
  let offered: string | null = null
  const kept: string[] = []
  const canUseTool = askUser({
    getPlace: () => null,
    onApproval: async (request) => ((offered = request.always), 'always'),
    onPermission: (permission) => kept.push(permission),
  })
  const options = { signal: new AbortController().signal, toolUseID: '1', requestId: '1' }
  const result = await canUseTool('Bash', { command: 'x' }, { ...options, suggestions, suppressAlwaysAllowRule })
  return { offered, now: result?.behavior === 'allow' ? result.updatedPermissions : null, kept }
}

test('always allow stays in the thread, and carries over to its next turns', async () => {
  const rules = [{ toolName: 'Bash', ruleContent: 'node -e "f(1)" *' }, { toolName: 'mcp__Roblox_Studio__run' }]
  const { offered, now, kept } = await always([
    { type: 'addRules', rules, behavior: 'allow', destination: 'localSettings' },
    { type: 'setMode', mode: 'acceptEdits', destination: 'session' },
  ])
  assert.match(offered ?? '', /node -e.*Studio's run.*all file changes/)
  assert.deepEqual(now?.map(({ destination }) => destination), ['session', 'session'])
  assert.deepEqual(permissionOptions(kept, 'ask'), {
    permissionMode: 'acceptEdits',
    additionalDirectories: [],
    settings: { permissions: { allow: ['Bash(node -e "f\\(1\\)" *)', 'mcp__Roblox_Studio__run'] } },
  })
  assert.deepEqual(permissionOptions([], 'ask', 'C:\\Users\\me (2)\\skills').settings.permissions.allow, ['Read(//c/Users/me \\(2\\)/skills/**)'])
  assert.equal(permissionOptions([], 'ask').permissionMode, 'default')
})

test('only full access skips asking, and auto wins over always allowing edits', () => {
  const edits = JSON.stringify({ type: 'setMode', mode: 'acceptEdits', destination: 'session' })
  assert.equal(permissionOptions([edits], 'auto').permissionMode, 'auto')
  assert.equal('allowDangerouslySkipPermissions' in permissionOptions([edits], 'auto'), false)
  const full = permissionOptions([edits], 'full')
  assert.deepEqual([full.permissionMode, 'allowDangerouslySkipPermissions' in full], ['bypassPermissions', true])
})

test('always allow is not offered when it would cover too much or nothing', async () => {
  const none = { offered: null, now: undefined, kept: [] }
  const rule: PermissionUpdate = {
    type: 'addRules',
    rules: [{ toolName: 'Bash' }],
    behavior: 'allow',
    destination: 'session',
  }
  assert.deepEqual(await always([]), none)
  assert.deepEqual(await always([rule], true), none)
  assert.deepEqual(await always([rule, { type: 'setMode', mode: 'bypassPermissions', destination: 'session' }]), none)
})

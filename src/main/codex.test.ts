import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import type { Access, Answer, Approval, Change, Place } from '../shared.ts'
import { LostSession, type Turn } from './claude.ts'
import { answerRequests, distrust, runCodexTurn, serverConfig } from './codex.ts'
import type { openCodex } from './codexServer.ts'
import { robloxTools } from './roblox.ts'
import type { StepReport } from './steps.ts'

const folder = tmpdir()
const obby: Place = { placeId: '1', name: 'Obby', studioId: 'mine' }
const signal = new AbortController().signal
const powershell = (script: string) => String.raw`"C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command '${script}'`

/** Answers requests as a thread would, with the user always giving `answer`. */
function thread(answer: Answer, { place = obby as Place | null, permissions = [] as string[], blender = true, access = 'ask' as Access, safe = false } = {}) {
  const asked: Omit<Approval, 'id'>[] = []
  const saved: string[] = []
  const told: string[] = []
  const reviewed: object[] = []
  const state = { place }
  const reply = answerRequests(
    {
      folder: 'C:\\obby',
      access,
      getPlace: () => state.place,
      takeBlender: () => blender,
      onStudio: () => {},
      permissions,
      onApproval: async (request) => (asked.push(request), answer),
      onPermission: (permission) => saved.push(permission),
    },
    [...robloxTools(obby)!.reading, 'mcp__lemonade_blender__look'],
    async (call) => (reviewed.push(call), safe),
  )
  const decide = async (method: string, params: object, patches: any[] = []) => {
    const result: any = await reply(method, params, signal, patches, (text) => told.push(text))
    return result.decision ?? result.action
  }
  return {
    asked, saved, told, reviewed, state,
    run: (command: string, more = {}) => decide('item/commandExecution/requestApproval', { kind: 'command', command, cwd: 'C:\\obby', ...more }),
    edit: (...files: string[]) => decide('item/fileChange/requestApproval', {}, files.map((path) => ({ path, kind: { type: 'add' }, diff: 'x\n' }))),
    use: (serverName: string, tool_name: string, tool_params?: object) =>
      decide('mcpServer/elicitation/request', { serverName, _meta: { codex_approval_kind: 'mcp_tool_call', tool_name, tool_params } }),
    decide,
  }
}

test('commands ask, except plain reads and exactly what is always allowed', async () => {
  const first = thread('always')
  assert.equal(await first.run(powershell('ls')), 'accept')
  assert.equal(first.asked.length, 0)
  assert.equal(await first.run(powershell('npm test')), 'accept')
  assert.deepEqual(first.asked.map(({ title, detail }) => [title, detail]), [['Codex wants to run a command in C:\\obby', 'npm test']])

  const next = thread('deny', { permissions: first.saved })
  assert.equal(await next.run(powershell('npm test')), 'accept')
  assert.equal(await next.run(powershell('npm test; rm a')), 'decline')
  assert.equal(await next.run(powershell('npm test'), { cwd: 'C:\\other' }), 'decline')
  assert.match(next.asked.at(-1)!.title, /C:\\other$/)
  // Even a read asks if it's somewhere else, or wants more than usual.
  assert.equal(await next.run(powershell('ls'), { cwd: 'C:\\other' }), 'decline')
  assert.equal(await next.run(powershell('ls'), { cwd: null }), 'decline')
  assert.equal(await next.run(powershell('ls'), { kind: 'writeStdin' }), 'decline')
  assert.equal(await next.run(powershell('ls'), { additionalPermissions: {} }), 'decline')
  assert.equal(next.asked.at(-1)?.always, null)
})

test("always allowing edits covers the thread's folder and nothing else", async () => {
  const first = thread('always')
  assert.equal(await first.edit('C:\\obby\\src\\a.lua'), 'accept')
  assert.match(first.asked[0]!.detail, /a\.lua/)
  const next = thread('deny', { permissions: first.saved })
  assert.equal(await next.edit('C:\\obby\\b.lua', '..c.lua', '.gitignore'), 'accept')
  for (const files of [['C:\\obby\\b.lua', 'C:\\other\\b.lua'], ['C:\\obby\\..\\b.lua'], ['D:\\b.lua'], ['C:\\obby2\\b.lua'], ['.git\\hooks\\pre-commit'], ['C:/obby/sub/.Codex/rules/a.rules'], []]) {
    assert.equal(await next.edit(...files), 'decline', files.join())
  }
  assert.equal(next.asked.at(-1)?.always, null)
})

test("a thread can only touch its own place, and is told why", async () => {
  const { use, asked, told, state } = thread('allow')
  assert.equal(await use('Roblox_Studio', 'script_read', { studio_id: 'mine' }), 'accept')
  assert.equal(asked.length, 0)
  assert.equal(await use('Roblox_Studio', 'execute_luau', { studio_id: 'mine', code: 'x' }), 'accept')
  assert.equal(asked[0]?.title, "Codex wants to use Studio's execute_luau")
  for (const tool of ['script_read', 'execute_luau']) assert.equal(await use('Roblox_Studio', tool, { studio_id: 'other' }), 'decline')
  assert.equal(await use('Roblox_Studio', 'execute_luau'), 'decline')
  assert.equal(await use('Roblox_Studio', 'close_place', { studio_id: 'mine' }), 'decline')
  assert.match(told[0]!, /studio_id is mine/)
  assert.equal(asked.length, 1)
  state.place = null
  assert.equal(await use('Roblox_Studio', 'script_read', { studio_id: 'mine' }), 'decline')
})

test('the block still holds for tools that are always allowed, and while the user decides', async () => {
  const first = thread('always')
  await first.use('Roblox_Studio', 'execute_luau', { studio_id: 'mine' })
  const next = thread('deny', { permissions: first.saved })
  assert.equal(await next.use('Roblox_Studio', 'execute_luau', { studio_id: 'mine' }), 'accept')
  assert.equal(await next.use('Roblox_Studio', 'execute_luau', { studio_id: 'other' }), 'decline')

  let place = obby
  const reply = answerRequests(
    { folder, access: 'ask', getPlace: () => place, takeBlender: () => true, onStudio: () => {}, permissions: [], onPermission: () => {}, onApproval: async () => ((place = { ...obby, studioId: 'reopened' }), 'allow') },
    [],
    async () => false,
  )
  const params = { serverName: 'Roblox_Studio', _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: 'execute_luau', tool_params: { studio_id: 'mine' } } }
  assert.deepEqual(await reply('mcpServer/elicitation/request', params, signal, [], () => {}), { action: 'decline', content: null, _meta: null })
})

test('full access never asks, but keeps to its own place', async () => {
  const { run, edit, use, asked, told } = thread('deny', { access: 'full' })
  assert.equal(await run(powershell('npm test')), 'accept')
  assert.equal(await run(powershell('npm test'), { kind: 'writeStdin', cwd: null }), 'accept')
  assert.equal(await edit('D:\\b.lua', '.git\\config'), 'accept')
  assert.equal(await use('Roblox_Studio', 'execute_luau', { studio_id: 'mine' }), 'accept')
  assert.equal(await use('Roblox_Studio', 'execute_luau', { studio_id: 'other' }), 'decline')
  assert.equal(told.length, 1)
  assert.equal(asked.length, 0)
  assert.equal(await thread('allow', { access: 'full', blender: false }).use('lemonade_blender', 'look', {}), 'decline')
})

test('looking at the scene in Blender skips asking, and scripts can always be allowed', async () => {
  const { use, asked, saved } = thread('always')
  assert.equal(await use('lemonade_blender', 'look', {}), 'accept')
  assert.equal(asked.length, 0)
  for (let time = 0; time < 2; time++) assert.equal(await use('lemonade_blender', 'run_script', { code: 'x' }), 'accept')
  assert.deepEqual([asked.length, asked[0]!.detail, asked[0]!.always, saved.length], [1, 'x', "Blender's run_script", 1])
  assert.equal(await thread('deny').use('lemonade_blender', 'run_script', { code: 'x' }), 'decline')
})

test("auto allows edits in the folder and what the reviewer allows, and asks about the rest", async () => {
  const safe = thread('deny', { access: 'auto', safe: true })
  assert.equal(await safe.run(powershell('npm test')), 'accept')
  assert.equal(await safe.use('Roblox_Studio', 'execute_luau', { studio_id: 'mine' }), 'accept')
  assert.deepEqual(safe.reviewed, [
    { name: 'exec_command', input: { cmd: 'npm test', workdir: 'C:\\obby' } },
    { name: 'execute_luau', namespace: 'mcp__Roblox_Studio', input: { studio_id: 'mine' } },
  ])
  assert.equal(await safe.edit('C:\\obby\\a.lua'), 'accept')
  // The reviewer has no say in these.
  assert.equal(await safe.use('Roblox_Studio', 'execute_luau', { studio_id: 'other' }), 'decline')
  assert.equal(safe.asked.length, 0)
  assert.equal(await safe.edit('D:\\b.lua'), 'decline')
  assert.equal(await safe.edit('.git\\config'), 'decline')
  assert.equal(await safe.run(powershell('ls'), { kind: 'writeStdin' }), 'decline')
  assert.deepEqual([safe.reviewed.length, safe.asked.length], [2, 3])

  const risky = thread('allow', { access: 'auto' })
  assert.equal(await risky.run(powershell('rm b')), 'accept')
  assert.deepEqual([risky.reviewed.length, risky.asked.length], [1, 1])
})

test('auto has deleted files reviewed too', async () => {
  const patches = [
    { path: 'C:\\obby\\a.lua', kind: { type: 'delete' }, diff: 'x\n' },
    { path: 'C:\\obby\\b.lua', kind: { type: 'add' }, diff: 'x\ny\n' },
  ]
  const [safe, risky] = [thread('deny', { access: 'auto', safe: true }), thread('deny', { access: 'auto' })]
  assert.equal(await safe.decide('item/fileChange/requestApproval', {}, patches), 'accept')
  const input = '*** Begin Patch\n*** Delete File: C:\\obby\\a.lua\n*** Add File: C:\\obby\\b.lua\n+x\n+y\n*** End Patch'
  assert.deepEqual([safe.reviewed, safe.asked.length], [[{ name: 'apply_patch', input }], 0])
  assert.equal(await risky.decide('item/fileChange/requestApproval', {}, patches), 'decline')
  assert.deepEqual([risky.reviewed.length, risky.asked.length], [1, 1])
})

test('anything but a clear yes is a no', async () => {
  const { run, asked } = thread('yes' as Answer)
  assert.equal(await run(powershell('npm test')), 'decline')
  assert.equal(asked.length, 1)
})

test('Blender is refused while another thread has it, and unknown questions get no', async () => {
  const { use, decide, told } = thread('allow', { blender: false })
  assert.equal(await use('lemonade_blender', 'look', {}), 'decline')
  assert.match(told[0]!, /Another thread/)
  assert.equal(await decide('mcpServer/elicitation/request', { serverName: 'x', mode: 'url', _meta: null }), 'decline')
  await assert.rejects(decide('attestation/generate', {}))
})

test("every call to Studio and Blender asks, whatever Codex's own settings say", () => {
  const config = serverConfig([robloxTools(obby)!]) as Record<string, any>
  assert.equal(config['mcp_servers.Roblox_Studio'].default_tools_approval_mode, 'prompt')
  assert.equal(config['mcp_servers.lemonade_blender'].enabled, false)
  const gated = serverConfig([], [{ type: 'http', name: 'lemonade_blender', url: 'http://127.0.0.1:1/blender', headers: [{ name: 'Authorization', value: 'Bearer x' }] }]) as Record<string, any>
  const { url, http_headers, default_tools_approval_mode } = gated['mcp_servers.lemonade_blender']
  assert.deepEqual([url, http_headers, default_tools_approval_mode], ['http://127.0.0.1:1/blender', { Authorization: 'Bearer x' }, 'prompt'])
  assert.equal((serverConfig([]) as Record<string, any>)['mcp_servers.Roblox_Studio'].enabled, false)
  assert.equal((serverConfig([]) as Record<string, any>)['mcp_servers.lemonade_threads'].enabled, false)
})

test("a project's own rules can't allow commands, wherever Codex saved that it's trusted", () => {
  const folders = Object.keys(distrust('C:\\Obby\\Src').projects)
  assert.deepEqual(folders, ['C:\\', 'c:\\', 'C:\\Obby', 'c:\\obby', 'C:\\Obby\\Src', 'c:\\obby\\src'])
})

/** Whether the last Codex that `play` closed has ended. */
let ended = false

/** Runs a turn against a Codex that says `notices` once the turn starts. */
async function play(notices: [method: string, params: object][], more: Partial<Turn> = {}, account: object | null = {}, onCall: (method: string, params: any) => void = () => {}) {
  const calls: [string, any][] = []
  const said = { sessions: [] as string[], deltas: '', texts: [] as string[], changes: [] as Omit<Change, 'id'>[], steps: [] as [string, StepReport][], usage: [] as unknown[] }
  let closed = false
  ended = false
  const open = (({ onNotice }: Parameters<typeof openCodex>[0]) => ({
    failed: new Promise<never>(() => {}),
    stop: () => {},
    async close() {
      closed = true
      await new Promise((resolve) => setTimeout(resolve, 20))
      ended = true
    },
    async request(method: string, params: any) {
      calls.push([method, params])
      onCall(method, params)
      if (method === 'account/read') return { account, requiresOpenaiAuth: true }
      if (method === 'thread/start' || method === 'thread/resume') return { thread: { id: 't' }, serviceTier: null }
      if (method === 'turn/interrupt') onNotice!('turn/completed', { threadId: 't', turn: { status: 'interrupted' } })
      if (method === 'turn/start') for (const [method, params] of notices) onNotice!(method, { threadId: 't', turnId: 'u', ...params })
      return {}
    },
  })) as unknown as typeof openCodex
  const turn: Turn = {
    folder, message: 'Hi', images: [], history: null, sessionId: null, cost: null, cli: 'codex', model: 'gpt-6-luna', effort: 'low', access: 'ask', permissions: [], stop: signal,
    getPlace: () => null, getBlender: () => null, takeBlender: () => true, delegate: null, onStudio: () => {},
    onSession: (id) => said.sessions.push(id), onDelta: (text) => (said.deltas += text), onText: (text) => said.texts.push(text),
    onStep: (...step) => said.steps.push(step), onApproval: async () => 'deny', onChange: (change) => said.changes.push(change), onUsage: (...usage) => said.usage.push(usage),
    onPermission: () => {}, onTitle: () => {}, ...more,
  }
  await runCodexTurn(turn, open).finally(() => assert(closed))
  return { calls: Object.fromEntries(calls), said }
}

const begun: [string, object] = ['turn/started', { turn: { id: 'u' } }]
const done: [string, object] = ['turn/completed', { turn: { status: 'completed' } }]

test('a turn streams, reports its edits and usage, and leaves out subagents', async () => {
  const usage = (totalTokens: number, more = {}) => ({
    tokenUsage: { total: { totalTokens }, last: { totalTokens: 1000, inputTokens: 900, cachedInputTokens: 0, outputTokens: 100 }, modelContextWindow: 10_000 }, ...more,
  })
  const reply = (text: string) => ({ item: { type: 'agentMessage', text } })
  const edit = { type: 'fileChange', id: 'e', status: 'completed', changes: [{ path: 'a.lua', kind: { type: 'add' }, diff: 'x\n' }] }
  const { calls, said } = await play([
    ['thread/tokenUsage/updated', usage(500, { turnId: 'earlier' })],
    begun,
    ['item/agentMessage/delta', { delta: 'Do' }],
    ['item/agentMessage/delta', { delta: 'No', threadId: 'subagent' }],
    ['item/completed', { ...reply('No'), threadId: 'subagent' }],
    ['item/completed', { item: edit }],
    ['item/completed', { item: { ...edit, status: 'declined' } }],
    // Neither is worth failing a turn for.
    ['item/completed', {}],
    ['item/completed', { item: { type: 'mcpToolCall', status: 'completed', server: 'Roblox_Studio', tool: 'multi_edit', arguments: {} } }],
    ['thread/tokenUsage/updated', usage(1500)],
    ['thread/tokenUsage/updated', usage(1500)],
    ['item/completed', reply('Done')],
    done,
  ], { sessionId: 't', cost: 1 })
  assert.deepEqual([said.sessions, said.deltas, said.texts, said.changes.length], [['t'], 'Do', ['Done'], 1])
  const [[cost, context]] = said.usage as [[number, number]]
  assert.equal(context, 10)
  assert(cost > 1 && cost < 1.1, String(cost))
  assert.equal(calls['thread/resume'].threadId, 't')
  assert.equal(calls['turn/start'].effort, 'low')
  assert.deepEqual(calls['thread/resume'].config.projects, distrust(folder).projects)
})

test('thoughts, commands and tools are steps, and messages and subagents are not', async () => {
  const command = { type: 'commandExecution', id: 'c', command: powershell('node -e "process.exit(3)"'), status: 'inProgress', commandActions: [{ type: 'unknown' }] }
  const read = { type: 'commandExecution', id: 'r', command: powershell('cat src/a.lua'), status: 'completed', exitCode: 0, aggregatedOutput: 'print(1)\n', commandActions: [{ type: 'read', name: 'a.lua', path: `${folder}\\src\\a.lua` }] }
  const { said, calls } = await play([
    begun,
    ['item/started', { item: { type: 'reasoning', id: 't', summary: [] } }],
    ['item/completed', { item: { type: 'reasoning', id: 't', summary: ['**Planning**\n\nFirst'] } }],
    ['item/started', { item: command }],
    ['item/completed', { item: { ...command, status: 'failed', exitCode: 3 } }],
    ['item/completed', { item: read }],
    ['item/completed', { item: { ...read, id: 'other' }, threadId: 'subagent' }],
    ['item/completed', { item: { type: 'mcpToolCall', id: 'm', server: 'Roblox_Studio', tool: 'script_read', status: 'completed', arguments: '{"studio_id":"a"}', result: { isError: true, content: [{ type: 'text', text: 'Closed' }] } } }],
    ['item/completed', { item: { type: 'fileChange', id: 'e', status: 'completed', changes: [{ path: `${folder}\\b.lua`, kind: { type: 'add' }, diff: 'x\n' }] } }],
    ['item/completed', { item: { type: 'agentMessage', id: 'a', text: 'Done' } }],
    done,
  ])
  assert.deepEqual(said.steps.map(([id, { kind, subject, state, output }]) => [id, kind, subject, state, output || null]), [
    ['t', 'thinking', 'Planning', 'done', null],
    ['c', 'command', 'node -e "process.exit(3)"', 'running', null],
    ['c', 'command', 'node -e "process.exit(3)"', 'failed', 'Exit code 3'],
    ['r', 'read', 'src\\a.lua', 'done', 'print(1)'],
    ['m', 'tool', "Studio's script_read", 'failed', 'Closed'],
    ['e', 'edit', 'b.lua', 'done', null],
  ])
  assert.equal(calls['turn/start'].summary, 'auto')
})

test('Codex records completed Studio edits and skips failed calls', async () => {
  const args = { file_path: 'game.Jump', edits: [{ old_string: 'before', new_string: 'after' }] }
  const item = { type: 'mcpToolCall', status: 'completed', server: 'Roblox_Studio', tool: 'multi_edit', arguments: args }
  const { said } = await play([
    begun,
    ['item/completed', { item }],
    ['item/completed', { item: { ...item, arguments: JSON.stringify(args) } }],
    ['item/completed', { item: { ...item, status: 'failed' } }],
    done,
  ])
  const change = { file: 'game.Jump', inStudio: true, added: 1, removed: 1, lines: ['-before', '+after'] }
  assert.deepEqual(said.changes, [change, change])
})

test('Codex can give out tasks through the gate, for as long as they take', async () => {
  const { calls } = await play([begun, done], { delegate: async () => '' })
  const server = calls['thread/start'].config['mcp_servers.lemonade_threads']
  assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+\/lemonade_threads$/)
  assert.deepEqual([server.default_tools_approval_mode, server.tool_timeout_sec], ['prompt', 86_400])
  assert.deepEqual(calls['thread/start'].config['features.code_mode.direct_only_tool_namespaces'], ['mcp__lemonade_threads'])
  assert.match(calls['turn/start'].additionalContext.lemonade.value, /delegate tool/)
})

test('Codex is closed even if its usage can’t be saved', async () => {
  // `play` checks that it was closed.
  await assert.rejects(play([begun, done], { onUsage: () => { throw new Error('disk is full') } }), /disk is full/)
})

test('a turn that was stopped or failed is only over once Codex has ended', async () => {
  const failing = { onUsage: () => { throw new Error('disk is full') } }
  for (const more of [{}, failing]) {
    const stop = new AbortController()
    await play([begun], { stop: stop.signal, ...more }, {}, (method) => method === 'turn/start' && setTimeout(() => stop.abort())).catch(() => {})
    assert.equal(ended, true)
  }
  await assert.rejects(play([begun, ['turn/completed', { turn: { status: 'failed' } }]]), /stopped early/)
  assert.equal(ended, true)
  // Nothing is left to wait for.
  await play([begun, done])
  assert.equal(ended, false)
})

test('only auto starts a second thread, which is never saved, to review calls', async () => {
  const starts: any[] = []
  const count = (more: Partial<Turn>) => play([begun, done], more, {}, (method, params) => method === 'thread/start' && starts.push(params.ephemeral))
  await count({})
  await count({ access: 'full' })
  assert.deepEqual(starts, [undefined, undefined])
  await count({ access: 'auto' })
  assert.deepEqual(starts.slice(2), [true, undefined])
})

test('images go along, without empty text', async () => {
  const { calls } = await play([begun, done], { message: '', images: [{ type: 'image/png', data: new Uint8Array([1]) }] })
  assert.deepEqual(calls['turn/start'].input, [{ type: 'image', url: 'data:image/png;base64,AQ==' }])
})

test("a session that's gone is told apart from other failures, before anything is sent", async () => {
  const resume = (message: string) => play([begun, done], { sessionId: 'old' }, {}, (method) => {
    assert.notEqual(method, 'turn/start')
    if (method === 'thread/resume') throw new Error(message)
  })
  await assert.rejects(resume('no rollout found for thread id old'), LostSession)
  await assert.rejects(resume('offline'), (error) => !(error instanceof LostSession))
})

test('a turn that fails or is signed out says why, and one that is stopped ends', async () => {
  await assert.rejects(play([begun, ['turn/completed', { turn: { status: 'failed', error: { message: 'Limit reached' } } }]]), /Limit reached/)
  await assert.rejects(play([], {}, null), /signed out/)
  const stop = new AbortController()
  const { calls } = await play([begun, ['item/agentMessage/delta', { delta: 'x' }]], { stop: stop.signal, onDelta: () => stop.abort() })
  assert.deepEqual(calls['turn/interrupt'], { threadId: 't', turnId: 'u' })
  // Before Codex said which turn it is.
  const early = new AbortController()
  const { calls: sent } = await play([begun], { stop: early.signal, onSession: () => early.abort() })
  assert.equal('turn/start' in sent, false)
})

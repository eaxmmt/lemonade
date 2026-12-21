import type { HookInput } from '@anthropic-ai/claude-agent-sdk'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Place } from '../shared.ts'
import { refusal, robloxOptions } from './roblox.ts'

const obby: Place = { placeId: '1', name: 'Obby', studioId: 'mine' }
const tool = (name: string) => `mcp__Roblox_Studio__${name}`

test("a thread can only touch its own place, and can't open or close any", () => {
  const luau = tool('execute_luau')
  assert.equal(refusal(luau, { studio_id: 'mine' }, obby), null)
  assert.match(refusal(luau, { studio_id: 'other' }, obby) ?? '', /mine/)
  assert.match(refusal(luau, {}, obby) ?? '', /mine/)
  assert.match(refusal(tool('script_read'), { studio_id: 'other' }, obby) ?? '', /mine/)
  assert.match(refusal(luau, { studio_id: 'mine' }, null) ?? '', /isn't open/)
  assert(refusal(tool('close_place'), { studio_id: 'mine' }, obby))
  assert(refusal(tool('open_place'), { studio_id: 'mine' }, obby))
  assert.equal(refusal(tool('list_roblox_studios'), {}, obby), null)
  assert.equal(refusal('Bash', { command: 'dir' }, null), null)
})

test('the block follows the place when it is reopened during a turn', async () => {
  let place: Place | null = obby
  const options = robloxOptions(() => place)
  const decide = async (studio_id: string) => {
    const event = { hook_event_name: 'PreToolUse', tool_name: tool('multi_edit'), tool_input: { studio_id } }
    const result = await options.hooks!.PreToolUse[0]!.hooks[0]!(event as HookInput)
    return result.hookSpecificOutput?.permissionDecision
  }
  assert.equal(await decide('mine'), undefined)
  assert.equal(await decide('other'), 'deny')
  place = { ...obby, studioId: 'reopened' }
  assert.equal(await decide('mine'), 'deny')
  assert.equal(await decide('reopened'), undefined)
  place = null
  assert.equal(await decide('reopened'), 'deny')
})

test('only a thread whose place is open gets the tools, and only reading skips asking', () => {
  assert.deepEqual(robloxOptions(() => null), {})
  const { allowedTools, mcpServers } = robloxOptions(() => obby)
  assert(mcpServers)
  assert(allowedTools?.includes(tool('script_read')))
  for (const name of ['execute_luau', 'multi_edit', 'start_stop_play', 'save_place', 'http_get', 'open_cloud_invoke']) {
    assert(!allowedTools?.includes(tool(name)), name)
  }
})

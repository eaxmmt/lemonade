import type { Options } from '@anthropic-ai/claude-agent-sdk'
import type { Place } from '../shared.ts'
import { SERVER_FILE } from './studio.ts'

const SERVER = 'Roblox_Studio'
const PREFIX = `mcp__${SERVER}__`

/** The tools that only look, so they don't ask first. Not `http_get`, which could send what it read anywhere. */
const READING = [
  'capture_plugin_gui',
  'get_best_practices',
  'get_console_output',
  'get_permissions',
  'get_roblox_skill',
  'get_studio_state',
  'inspect_instance',
  'list_plugin_actions',
  'list_plugin_guis',
  'list_roblox_skills',
  'list_roblox_studios',
  'screen_capture',
  'script_grep',
  'script_read',
  'script_search',
  'search_asset',
  'search_game_tree',
  'wait_job_finished',
]

/** Why a thread may not use a tool, or null if it may. `place` is the thread's own, if it's open. */
export function refusal(tool: string, input: unknown, place: Place | null): string | null {
  if (!tool.startsWith(PREFIX)) return null
  const name = tool.slice(PREFIX.length)
  if (name === 'list_roblox_studios') return null
  if (name === 'open_place' || name === 'close_place') {
    return 'Only the user opens and closes places, because other threads may be using them.'
  }
  if (!place) return "This thread's place isn't open in Studio now. Ask the user to open it."
  if ((input as { studio_id?: unknown }).studio_id !== place.studioId) {
    return `This thread may only use its own place. Its studio_id is ${place.studioId} now.`
  }
  return null
}

/** Studio's tools for a thread whose place is open, and nothing for the others. */
export function robloxOptions(getPlace: () => Place | null) {
  const place = getPlace()
  if (!place) return {}
  return {
    mcpServers: { [SERVER]: { command: 'cmd.exe', args: ['/d', '/c', SERVER_FILE] } },
    allowedTools: READING.map((name) => PREFIX + name),
    // Runs before every call, even ones that are always allowed or come from a subagent.
    hooks: {
      PreToolUse: [
        {
          hooks: [
            async (event) => {
              if (event.hook_event_name !== 'PreToolUse') return {}
              const reason = refusal(event.tool_name, event.tool_input, getPlace())
              if (reason === null) return {}
              return {
                hookSpecificOutput: {
                  hookEventName: 'PreToolUse',
                  permissionDecision: 'deny',
                  permissionDecisionReason: reason,
                },
              }
            },
          ],
        },
      ],
    },
    systemPrompt: {
      type: 'preset',
      preset: 'claude_code',
      append:
        `This conversation is about the Roblox place ${JSON.stringify(place.name)}, which is open in Roblox Studio. ` +
        `Work on it with the ${SERVER} tools, with studio_id ${place.studioId}. They refuse any other Studio.`,
    },
  } satisfies Options
}

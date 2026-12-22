import type { Place } from '../shared.ts'
import type { AppTools } from './claude.ts'
import { systemProgram } from './processes.ts'
import { SERVER_FILE } from './studio.ts'

export const ROBLOX_SERVER = 'Roblox_Studio'
const PREFIX = `mcp__${ROBLOX_SERVER}__`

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

export const isStudioTool = (tool: string) => tool.startsWith(PREFIX)

/** Why a thread may not use a tool, or null if it may. `place` is the thread's own, if it's open. */
export function refusal(tool: string, input: unknown, place: Place | null): string | null {
  // The user may have given their agents Studio's server under another name. Only its tools take this.
  const isOther = tool.startsWith('mcp__') && Object(input).studio_id !== undefined
  if (!isStudioTool(tool) && !isOther) return null
  const name = tool.replace(/^mcp__.+?__/, '')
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

/** Studio's tools for a thread whose place is open, or null for the others. */
export function robloxTools(place: Place | null): AppTools | null {
  if (!place) return null
  return {
    servers: {
      [ROBLOX_SERVER]: {
        command: systemProgram('cmd.exe'),
        args: ['/d', '/c', SERVER_FILE],
        // It runs in the project's folder, and would look there first for programs it starts by name.
        env: { NoDefaultCurrentDirectoryInExePath: '1' },
      },
    },
    reading: READING.map((name) => PREFIX + name),
    about:
      `This conversation is about the Roblox place ${JSON.stringify(place.name)}, which is open in Roblox Studio. ` +
      `Work on it with the ${ROBLOX_SERVER} tools, with studio_id ${place.studioId}. They refuse any other Studio. ` +
      'Use multi_edit for script creation and source changes whenever possible so Lemonade can show the diff.',
  }
}

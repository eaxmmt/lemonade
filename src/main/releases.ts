import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import type { Agent } from '../shared.ts'

const ANSWER_TIME = 15_000

async function get(url: string): Promise<Response> {
  const response = await fetch(url, { signal: AbortSignal.timeout(ANSWER_TIME) })
  if (!response.ok) throw new Error(`${url} answered with ${response.status}.`)
  return response
}

const getJson = async (url: string) => ((await get(url)).json() as Promise<{ version?: unknown }>)

/** Claude Code's own updater follows the channel in its settings. */
async function getClaudeChannel(): Promise<'latest' | 'stable'> {
  const folder = process.env['CLAUDE_CONFIG_DIR'] ?? path.join(homedir(), '.claude')
  try {
    const settings = JSON.parse(await readFile(path.join(folder, 'settings.json'), 'utf8')) as { autoUpdatesChannel?: unknown }
    return settings.autoUpdatesChannel === 'stable' ? 'stable' : 'latest'
  } catch {
    return 'latest'
  }
}

/** Where each agent's maker says what its newest version is. */
const RELEASES: Record<Agent, () => Promise<unknown>> = {
  claude: async () => (await get(`https://downloads.claude.ai/claude-code-releases/${await getClaudeChannel()}`)).text(),
  codex: async () => (await getJson('https://registry.npmjs.org/@openai/codex/latest')).version,
  antigravity: async () =>
    (await getJson('https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/windows_amd64.json')).version,
}

/** The newest version of an agent. */
export async function getLatestVersion(agent: Agent): Promise<string> {
  const version = String(await RELEASES[agent]()).trim()
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("The newest version couldn't be read.")
  return version
}

const parts = (version: string) => version.split(/[.+-]/).slice(0, 3).map(Number)

export function isNewer(version: string, than: string): boolean {
  const [a, b] = [parts(version), parts(than)]
  const at = a.findIndex((part, index) => part !== b[index])
  return at !== -1 && a[at]! > (b[at] ?? 0)
}

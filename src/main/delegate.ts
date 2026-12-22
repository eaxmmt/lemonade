import type { AgentModel, Cli, ModelSettings } from '../shared.ts'
import { AGENT_NAMES } from './agents.ts'
import type { AppTools } from './claude.ts'
import type { OwnServer } from './servers.ts'

/** Not just "lemonade", which Blender's server starts with too. */
export const DELEGATE_SERVER = 'lemonade_threads'
export const DELEGATE_TOOL = `mcp__${DELEGATE_SERVER}__delegate`

/** Something an agent wants another one to do. */
export interface Task {
  agent: Cli
  /** As the agent wrote it, if it picked one. */
  model: string | null
  task: string
}

/** Resolves to the other agent's reply, and rejects with why there isn't one. The signal stops the other agent. */
export type Delegate = (task: Task, signal: AbortSignal) => Promise<string>

const AGENTS = Object.keys(AGENT_NAMES) as Cli[]

const TOOL: OwnServer['tools'][number] = {
  name: 'delegate',
  description:
    'Gives a task to another agent, and waits for its reply, which can take long. It works in a new thread of its own that the user can see, ' +
    'in the same folder and with the same access. Only one can work for you at a time.',
  inputSchema: {
    type: 'object',
    properties: {
      agent: { enum: AGENTS, description: AGENTS.map((agent) => `${agent} is ${AGENT_NAMES[agent]}`).join(', ') + '.' },
      task: { type: 'string', description: "Everything it has to know. It hasn't seen this conversation. Say what to reply with too, because that's all you get back." },
      model: { type: 'string', description: 'Only if the user named one.' },
    },
    required: ['agent', 'task'],
  },
  // Otherwise Claude Code only shows it after a search, and Claude guesses its input first.
  _meta: { 'anthropic/alwaysLoad': true },
}

/** Lets an agent give tasks to others, or null if it can't. */
export function delegateTools(delegate: Delegate | null): AppTools | null {
  if (!delegate) return null
  return {
    servers: {
      [DELEGATE_SERVER]: {
        tools: [TOOL],
        slow: true,
        async call(tool, input, signal) {
          if (tool !== TOOL.name) throw new Error(`There's no tool called ${tool}.`)
          return { text: await delegate(readTask(input), signal) }
        },
      },
    },
    // It uses another plan, so it asks.
    reading: [],
    about: `When the user asks for another agent, such as ${Object.values(AGENT_NAMES).join(', ')}, give it the task with the ${DELEGATE_SERVER} delegate tool. Don't use it unasked.`,
  }
}

function readTask({ agent, task, model }: Record<string, unknown>): Task {
  if (!AGENTS.includes(agent as Cli)) throw new Error(`The agent has to be one of ${AGENTS.join(', ')}.`)
  if (typeof task !== 'string' || !task.trim()) throw new Error('A task is required.')
  return { agent: agent as Cli, task, model: typeof model === 'string' && model.trim() ? model.trim() : null }
}

/** The ID of the model for a task: the one asked for, the thread's own, or the best the other agent has. */
export async function pickModel({ agent, model }: Task, own: Pick<ModelSettings, 'cli' | 'model'>, getModels: (agent: Cli) => Promise<AgentModel[]>): Promise<string> {
  if (model === null && agent === own.cli) return own.model
  // Antigravity's others are the other agents' own.
  const offered = (await getModels(agent)).filter(({ id }) => agent !== 'antigravity' || id.startsWith('gemini-'))
  if (offered.length === 0) throw new Error(`${AGENT_NAMES[agent]} doesn't say which models it has. The user may have to sign in to it.`)
  if (model === null) return (offered.find(({ older }) => !older) ?? offered[0]!).id
  // Claude Code leaves out whose they are.
  const plain = (name: string) => name.toLowerCase().replace(/^claude /, '')
  const found = offered.find(({ id, name }) => id === model.toLowerCase() || plain(name) === plain(model))
  if (!found) throw new Error(`${AGENT_NAMES[agent]} doesn't have ${model}. It has ${offered.map(({ name }) => name).join(', ')}.`)
  return found.id
}

import type { AgentModel, Cli, Effort } from '../shared.ts'

export type Provider = Cli

export interface Model {
  id: string
  name: string
  provider: Provider
  /** Hidden until "Show more". */
  older?: boolean
}

export const PROVIDERS: Record<Provider, string> = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' }

/** Shown for each provider until it has said what it offers. */
const BUILT_IN: Model[] = [
  { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', provider: 'claude' },
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', provider: 'claude' },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', provider: 'claude' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', provider: 'claude' },
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', provider: 'claude', older: true },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', provider: 'claude', older: true },
  { id: 'claude-opus-5', name: 'Claude Opus 5', provider: 'claude', older: true },
  { id: 'claude-sonnet-5', name: 'Claude Sonnet 5', provider: 'claude', older: true },
  { id: 'claude-fable-5', name: 'Claude Fable 5', provider: 'claude', older: true },
  { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', provider: 'codex' },
  { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', provider: 'codex' },
  { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', provider: 'codex' },
  { id: 'gpt-6-luna', name: 'GPT-6 Luna', provider: 'codex' },
  { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', provider: 'codex', older: true },
  { id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol', provider: 'codex', older: true },
  { id: 'gpt-6-astra', name: 'GPT-6 Astra', provider: 'codex', older: true },
  { id: 'gpt-6-sol', name: 'GPT-6 Sol', provider: 'codex', older: true },
  { id: 'gemini-4-neon', name: 'Gemini Neon', provider: 'antigravity' },
  { id: 'gemini-4-carbon', name: 'Gemini Carbon', provider: 'antigravity' },
  { id: 'gemini-helium', name: 'Gemini Helium', provider: 'antigravity' },
  { id: 'gemini-4-hydrogen', name: 'Gemini Hydrogen', provider: 'antigravity' },
]

export const EFFORTS: Record<Effort, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra High',
  max: 'Max',
}

export interface Choice {
  model: Model
  effort: Effort
}

const CHOICE_KEY = 'model'
const MODELS_KEY = 'models'
const STARRED_KEY = 'starredModels'

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

type Offered = Partial<Record<Provider, Model[]>>

let offered = (read(MODELS_KEY) ?? {}) as Offered
let models = combine()
const listeners = new Set<() => void>()

function combine(): Model[] {
  return (Object.keys(PROVIDERS) as Provider[]).flatMap((provider) => {
    const own = offered[provider]
    return Array.isArray(own) ? own : BUILT_IN.filter((model) => model.provider === provider)
  })
}

export const getModels = (): Model[] => models

export function subscribeModels(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Takes what a provider says it offers, and keeps it for the next start. */
export function saveModels(provider: Provider, found: AgentModel[]): void {
  const own = new Map<string, Model>()
  for (const { id, name, older } of found) {
    // Antigravity's other models are the other providers' own, under IDs that would be mixed up with theirs.
    if (provider === 'antigravity' && !id.startsWith('gemini-')) continue
    // Claude Code leaves out whose they are.
    const fullName = provider === 'claude' && !name.startsWith('Claude') ? `Claude ${name}` : name
    if (!own.has(id)) own.set(id, { id, name: fullName, provider, older })
  }
  // It couldn't say. What it offered last is a better guess than nothing.
  if (own.size === 0) return
  offered = { ...offered, [provider]: [...own.values()] }
  localStorage.setItem(MODELS_KEY, JSON.stringify(offered))
  models = combine()
  for (const listener of listeners) listener()
}

/** The model picked last, which new composers start with. A thread that has started keeps to its provider until another is picked. */
export function loadChoice(only: Provider | null): Choice {
  const saved = read(CHOICE_KEY) as { model?: string; effort?: string } | null
  const allowed = models.filter((model) => only === null || model.provider === only)
  return {
    model: allowed.find((model) => model.id === saved?.model) ?? allowed[0]!,
    effort: saved?.effort && saved.effort in EFFORTS ? (saved.effort as Effort) : 'medium',
  }
}

/** The choice as its provider offers it now. What was picked may have been renamed since, or be gone. */
export function updateChoice(choice: Choice): Choice {
  const { id, provider } = choice.model
  const model = models.find((model) => model.id === id && model.provider === provider) ?? loadChoice(provider).model
  return { ...choice, model }
}

export function saveChoice({ model, effort }: Choice): void {
  localStorage.setItem(CHOICE_KEY, JSON.stringify({ model: model.id, effort }))
}

export function loadStarred(): string[] {
  const saved = read(STARRED_KEY)
  return Array.isArray(saved) ? saved : []
}

export function saveStarred(ids: string[]): void {
  localStorage.setItem(STARRED_KEY, JSON.stringify(ids))
}

/** Models matching a search look in every provider. Otherwise it's one tab's models. */
export function listModels(models: Model[], tab: Provider | 'starred', search: string, starred: string[]): Model[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length > 0) return models.filter(({ name }) => words.every((word) => name.toLowerCase().includes(word)))
  return models.filter((model) => (tab === 'starred' ? starred.includes(model.id) : model.provider === tab))
}

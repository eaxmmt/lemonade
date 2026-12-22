import type { Cli, Effort } from '../shared.ts'

export type Provider = Cli

export interface Model {
  id: string
  name: string
  provider: Provider
  /** Hidden until "Show more". */
  older?: boolean
}

export const PROVIDERS: Record<Provider, string> = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' }

export const MODELS: Model[] = [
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
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon', provider: 'antigravity' },
  { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', provider: 'antigravity' },
  { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', provider: 'antigravity' },
  { id: 'gemini-4-argon', name: 'Gemini 4 Argon', provider: 'antigravity' },
  { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', provider: 'antigravity', older: true },
  { id: 'gemini-3.7-flash', name: 'Gemini 3.7 Flash', provider: 'antigravity', older: true },
  { id: 'gemini-3.6-flash', name: 'Gemini 3.6 Flash', provider: 'antigravity', older: true },
  { id: 'gemini-3.1-pro', name: 'Gemini 3.1 Pro', provider: 'antigravity', older: true },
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
const STARRED_KEY = 'starredModels'

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

/** The model picked last, which new composers start with. A thread that has started keeps to its provider until another is picked. */
export function loadChoice(only: Provider | null): Choice {
  const saved = read(CHOICE_KEY) as { model?: string; effort?: string } | null
  const models = MODELS.filter((model) => only === null || model.provider === only)
  return {
    model: models.find((model) => model.id === saved?.model) ?? models[0]!,
    effort: saved?.effort && saved.effort in EFFORTS ? (saved.effort as Effort) : 'medium',
  }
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
export function listModels(tab: Provider | 'starred', search: string, starred: string[]): Model[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length > 0) return MODELS.filter(({ name }) => words.every((word) => name.toLowerCase().includes(word)))
  return MODELS.filter((model) => (tab === 'starred' ? starred.includes(model.id) : model.provider === tab))
}

import type { Step, StepKind } from '../shared.ts'

/** What to call a step while it runs, and once it's over. */
const VERBS: Record<StepKind, [running: string, over: string]> = {
  thinking: ['Thinking', 'Thought'],
  command: ['Running', 'Ran'],
  read: ['Reading', 'Read'],
  search: ['Searching for', 'Searched for'],
  edit: ['Editing', 'Edited'],
  web: ['Looking up', 'Looked up'],
  agent: ['Working with a subagent on', 'Had a subagent'],
  tool: ['Using', 'Used'],
}

export const verb = ({ kind, state }: Step) => VERBS[kind][state === 'running' ? 0 : 1]

/** What a kind's steps add up to, the most telling first. Thoughts aren't worth counting. */
const TOTALS: [kind: StepKind, verb: string, one: string, many: string][] = [
  ['edit', 'edited', 'file', 'files'],
  ['command', 'ran', 'command', 'commands'],
  ['read', 'read', 'file', 'files'],
  ['search', 'ran', 'search', 'searches'],
  ['web', 'looked up', 'page', 'pages'],
  ['agent', 'used', 'subagent', 'subagents'],
  ['tool', 'used', 'tool', 'tools'],
]

/** How many kinds to name. The rest are only counted. */
const NAMED = 2

const list = new Intl.ListFormat('en')

/** Steps in a few words, such as "Ran 16 commands, read 1 file, and performed 5 other actions". */
export function sumUp(steps: Step[]): string {
  const kinds = Map.groupBy(steps, ({ kind }) => kind)
  const totals = TOTALS.filter(([kind]) => kinds.has(kind))
  const parts = totals.slice(0, NAMED).map(([kind, verb, one, many]) => {
    const subjects = kinds.get(kind)!.map(({ subject }) => subject)
    // The same file is often edited or read more than once, and Codex can name several in one step.
    const count = kind === 'edit' || kind === 'read' ? new Set(subjects.flatMap((subject) => subject.split(', '))).size : subjects.length
    return `${verb} ${count} ${count === 1 ? one : many}`
  })
  const others = totals.slice(NAMED).reduce((sum, [kind]) => sum + kinds.get(kind)!.length, 0)
  if (others > 0) parts.push(`performed ${others} other ${others === 1 ? 'action' : 'actions'}`)
  const text = list.format(parts) || 'thought about it'
  return text[0]!.toUpperCase() + text.slice(1)
}

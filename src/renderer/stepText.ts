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

/** What a kind's steps add up to. Thoughts aren't worth counting. */
const TOTALS: [StepKind, (count: number) => string][] = [
  ['edit', (n) => `edited ${n === 1 ? 'a file' : `${n} files`}`],
  ['command', (n) => `ran ${n === 1 ? 'a command' : `${n} commands`}`],
  ['read', (n) => `read ${n === 1 ? 'a file' : `${n} files`}`],
  ['search', (n) => `searched ${n === 1 ? 'once' : `${n} times`}`],
  ['web', (n) => `looked up ${n === 1 ? 'a page' : `${n} pages`}`],
  ['agent', (n) => `used ${n === 1 ? 'a subagent' : `${n} subagents`}`],
  ['tool', (n) => `used ${n === 1 ? 'a tool' : `tools ${n} times`}`],
]

/** Steps in a few words, such as "Edited 2 files, ran a command". */
export function sumUp(steps: Step[]): string {
  const parts = TOTALS.flatMap(([kind, say]) => {
    const subjects = steps.filter((step) => step.kind === kind).map(({ subject }) => subject)
    // The same file is often edited or read more than once, and Codex can name several in one step.
    const count = kind === 'edit' || kind === 'read' ? new Set(subjects.flatMap((subject) => subject.split(', '))).size : subjects.length
    return count > 0 ? [say(count)] : []
  })
  const text = parts.join(', ') || 'thought about it'
  return text[0]!.toUpperCase() + text.slice(1)
}

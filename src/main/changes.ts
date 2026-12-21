import { diff } from 'node:util'
import type { Change } from '../shared.ts'

/** Longer changes are cut, so one huge file can't slow the window down. */
const MAX_LINES = 1000

interface Edit {
  old_string: string
  new_string: string
  replace_all?: boolean
}

const signed = (sign: string, text: string) =>
  text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/).map((line) => sign + line)

/** What a tool that just finished changed, or null if it isn't one that edits files or Studio scripts. */
export function readChange(tool: string, input: unknown, response: unknown): Omit<Change, 'id'> | null {
  let file: string
  let hunks: string[][]
  const inStudio = tool === 'mcp__Roblox_Studio__multi_edit'
  if (inStudio) {
    const { file_path, edits } = input as { file_path: string; edits: Edit[] }
    file = file_path
    hunks = edits.map((edit) => [
      ...(edit.replace_all ? ['@@ every match'] : []),
      ...signed('-', edit.old_string),
      ...signed('+', edit.new_string),
    ])
  } else if (tool === 'Edit' || tool === 'Write') {
    const { filePath, structuredPatch, type, content } = response as {
      filePath: string
      structuredPatch: { newStart: number; lines: string[] }[]
      type?: 'create' | 'update'
      content?: string
    }
    file = filePath
    hunks =
      type === 'create'
        ? [signed('+', content ?? '')]
        : structuredPatch.map(({ newStart, lines }) => [`@@ line ${newStart}`, ...lines])
  } else return null

  return toChange(file, inStudio, hunks.flat())
}

/** One file of a patch that Codex applied. A new or deleted file's diff is just its content. */
export function readPatch({ path, kind, diff }: { path: string; kind: { type: string; move_path?: string | null }; diff: string }): Omit<Change, 'id'> {
  if (kind.type !== 'update') return toChange(path, false, signed(kind.type === 'add' ? '+' : '-', diff))
  const lines = signed('', diff)
    // Notes about a missing newline at the end.
    .filter((line) => !line.startsWith('\\'))
    .map((line) => line.replace(/^@@ -\S+ \+(\d+).*/, '@@ line $1'))
  return toChange(kind.move_path ?? path, false, lines)
}

/** How many unchanged lines to show around a change. */
const CONTEXT = 3

/** A file's whole text before and after an edit. Without `before`, it's new. */
export function readTexts(file: string, before: string | null, after: string): Omit<Change, 'id'> {
  if (before === null) return toChange(file, false, signed('+', after))
  // It says what the first has that the second doesn't, so the newer goes first.
  const steps = diff(signed('', after), signed('', before)).map(([kind, text]) => (kind === 0 ? ' ' : kind === 1 ? '+' : '-') + text)
  const near = steps.map((_, at) => steps.slice(Math.max(0, at - CONTEXT), at + CONTEXT + 1).some((step) => step[0] !== ' '))
  let line = 1
  const lines = steps.flatMap((step, at) => {
    const start = near[at] && !near[at - 1] ? [`@@ line ${line}`] : []
    if (step[0] !== '-') line++
    return near[at] ? [...start, step] : []
  })
  return toChange(file, false, lines)
}

function toChange(file: string, inStudio: boolean, lines: string[]): Omit<Change, 'id'> {
  const count = (sign: string) => lines.filter((line) => line.startsWith(sign)).length
  return {
    file,
    inStudio,
    added: count('+'),
    removed: count('-'),
    lines: lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `@@ ${lines.length - MAX_LINES} more lines`] : lines,
  }
}

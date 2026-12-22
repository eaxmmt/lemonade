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
  const steps = compare(signed('', before), signed('', after)) ?? [...signed('-', before), ...signed('+', after)]
  const near = steps.map((_, at) => steps.slice(Math.max(0, at - CONTEXT), at + CONTEXT + 1).some((step) => step[0] !== ' '))
  let line = 1
  const lines = steps.flatMap((step, at) => {
    const start = near[at] && !near[at - 1] ? [`@@ line ${line}`] : []
    if (step[0] !== '-') line++
    return near[at] ? [...start, step] : []
  })
  return toChange(file, false, lines)
}

/** The most lines two versions can differ by and still be compared, because that takes time and memory for its square. */
const MAX_APART = 2000

/** The lines of both, starting with a space if they're the same, "-" if only the old has it and "+" if only the new. Null if they differ too much. It's Myers' algorithm. */
function compare(old: string[], now: string[]): string[] | null {
  /** How far into the old each diagonal gets, for each number of differences. A diagonal is how much further that is than into the new. */
  const reached: Int32Array[] = []
  const from = (diagonal: number, apart: number) => {
    const last = reached[apart - 1]!
    const at = (diagonal: number) => last[diagonal + apart - 1]!
    const adds = diagonal === -apart || (diagonal !== apart && at(diagonal - 1) < at(diagonal + 1))
    return { adds, start: adds ? at(diagonal + 1) : at(diagonal - 1) + 1 }
  }
  for (let apart = 0; apart <= MAX_APART; apart++) {
    const next = new Int32Array(2 * apart + 1)
    reached.push(next)
    for (let diagonal = -apart; diagonal <= apart; diagonal += 2) {
      let at = apart === 0 ? 0 : from(diagonal, apart).start
      while (at < old.length && at - diagonal < now.length && old[at] === now[at - diagonal]) at++
      next[diagonal + apart] = at
      if (at < old.length || at - diagonal < now.length) continue
      return trace(apart)
    }
  }
  return null

  function trace(apart: number): string[] {
    const lines: string[] = []
    let at = old.length
    let diagonal = old.length - now.length
    for (; apart > 0; apart--) {
      const { adds, start } = from(diagonal, apart)
      while (at > start) lines.push(` ${old[--at]}`)
      lines.push(adds ? `+${now[at - diagonal - 1]}` : `-${old[--at]}`)
      diagonal += adds ? 1 : -1
    }
    while (at > 0) lines.push(` ${old[--at]}`)
    return lines.reverse()
  }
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

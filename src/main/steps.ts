import path from 'node:path'
import type { Step, StepDetails } from '../shared.ts'
import { describe, nameTool } from './claude.ts'
import { DELEGATE_TOOL } from './delegate.ts'

/** What a CLI says about a step. The first report says what it is, and later ones only what changed. */
export type StepReport = Partial<Pick<Step, 'kind' | 'subject' | 'state'> & StepDetails>

const MAX_SUBJECT = 200
const MAX_TEXT = 10_000

/** Cuts what's too long to keep. Its end stays, because that's where commands say how they went. */
export function shorten({ subject, detail, output, ...rest }: StepReport): StepReport {
  return {
    ...rest,
    ...(subject !== undefined && { subject: subject.trim().replace(/\s+/g, ' ').slice(0, MAX_SUBJECT) }),
    detail: cut(detail),
    output: cut(output),
  }
}

function cut(text: string | null | undefined): string | null {
  if (!text) return null
  if (text.length <= MAX_TEXT) return text
  const half = MAX_TEXT / 2
  return `${text.slice(0, half)}\n\n… ${text.length - MAX_TEXT} characters left out …\n\n${text.slice(-half)}`
}

/** What a tool call is about, going by Claude Code's names for its tools and for those of apps. */
export function describeCall(tool: string, input: Record<string, unknown>, folder: string): Required<Pick<StepReport, 'kind' | 'subject' | 'detail'>> {
  const text = (key: string) => (typeof input[key] === 'string' ? input[key] : '')
  const file = text('file_path') || text('notebook_path')
  const step = (kind: Step['kind'], subject: string, detail = describe(tool, input)) => ({ kind, subject: subject || nameTool(tool), detail })
  if (tool === 'Bash' || tool === 'PowerShell') return step('command', text('command'))
  if (tool === 'Read') return step('read', shortPath(folder, file), file)
  if (tool === 'Grep' || tool === 'Glob') return step('search', text('pattern'))
  if (tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit') return step('edit', shortPath(folder, file))
  // Its file is a script in the place, not a path.
  if (tool.endsWith('__multi_edit')) return step('edit', file)
  if (tool === 'WebSearch' || tool === 'WebFetch') return step('web', text('query') || text('url'))
  if (tool === 'Task' || tool === 'Agent') return step('agent', text('description'), text('prompt'))
  if (tool === DELEGATE_TOOL) return step('agent', text('task'))
  return step('tool', nameTool(tool))
}

/** A thought, named after how it starts. */
export function describeThought(text: string): StepReport {
  const thought = text.trim()
  return { kind: 'thinking', subject: thought.split('\n', 1)[0]!.replace(/\*\*|^#+ /g, ''), state: 'done', detail: thought }
}

/** A file's path from the thread's folder, or all of it if it's elsewhere. */
export function shortPath(folder: string, file: string): string {
  const relative = path.relative(folder, file)
  return !relative || path.isAbsolute(relative) || relative.startsWith('..') ? file : relative
}

/** The text in what a tool sent back, which may have images too. */
export function readOutput(content: unknown): string | null {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return null
  return content.flatMap((part) => (part?.type === 'text' ? [part.text] : part?.type === 'image' ? ['(an image)'] : [])).join('\n') || null
}

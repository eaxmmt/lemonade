import type { Step, StepDetails } from '../shared.ts'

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

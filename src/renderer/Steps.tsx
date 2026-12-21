import { memo, useEffect, useState } from 'react'
import type { Step, StepDetails, StepKind } from '../shared.ts'
import { describeError } from './errors.ts'
import { Icon, type IconName } from './icons.tsx'
import { MessageText } from './MessageText.tsx'
import { sumUp, verb } from './stepText.ts'

const ICONS: Record<StepKind, IconName> = { thinking: 'thought', command: 'terminal', read: 'file', search: 'search', edit: 'pencil', web: 'globe', agent: 'agent', tool: 'tool' }

interface Props {
  steps: Step[]
  /** The agent may still add to these. */
  live: boolean
}

/** What an agent did between two messages: one line that opens to every step, then what it's doing right now. */
export const Steps = memo(function Steps({ steps, live }: Props) {
  const [open, setOpen] = useState(false)
  const running = live ? steps.filter(({ state }) => state === 'running') : []
  const over = steps.filter((step) => !running.includes(step))
  const alone = over.length === 1
  const last = steps.at(-1)!
  const shown = open || alone ? over : live && last.kind === 'thinking' ? [last] : []
  const failed = over.filter(({ state }) => state === 'failed').length
  const kinds = new Set(over.map(({ kind }) => kind).filter((kind) => kind !== 'thinking'))
  const [kind = 'thinking'] = kinds

  return (
    <div className="steps">
      {over.length > 1 && (
        <button className="step" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={kinds.size > 1 ? 'hammer' : ICONS[kind]} />
          <span className="truncate step-subject">{sumUp(over)}</span>
          {failed > 0 && <span className="step-state">{failed} failed</span>}
        </button>
      )}
      {shown.length > 0 && (
        <div className={open && !alone ? 'step-list' : undefined}>
          {shown.map((step) => (
            <StepRow key={step.id} step={step} />
          ))}
        </div>
      )}
      {running.map((step) => (
        <StepRow key={step.id} step={step} />
      ))}
    </div>
  )
})

/** Shown while the agent works out what to do next. */
export function Thinking() {
  return (
    <p className="step running" role="status">
      <Icon name="thought" />
      Thinking
    </p>
  )
}

const StepRow = memo(function StepRow({ step }: { step: Step }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={`step ${step.state}`} aria-expanded={open} title={step.subject} onClick={() => setOpen(!open)}>
        <Icon name={ICONS[step.kind]} />
        <span className="truncate">
          {verb(step)} <span className="step-subject">{step.subject}</span>
        </span>
        {step.state === 'failed' && <span className="step-state">Failed</span>}
        {step.state === 'stopped' && <span className="step-state">Stopped</span>}
      </button>
      {open && <Details step={step} />}
    </>
  )
})

/** Loads the long parts, and again once the step is over. */
function Details({ step: { id, kind, state } }: { step: Step }) {
  const [details, setDetails] = useState<StepDetails>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    let closed = false
    window.lemonade.getStep(id).then(
      (loaded) => !closed && setDetails(loaded),
      (cause: unknown) => !closed && setError(describeError(cause)),
    )
    return () => {
      closed = true
    }
  }, [id, state])

  if (error) return <p className="step-details error">{error}</p>
  if (!details) return null
  const { detail, output } = details
  if (kind === 'thinking') return <div className="step-details thought"><MessageText text={detail ?? ''} /></div>
  return (
    <div className="step-details">
      {detail && <pre tabIndex={0}>{detail}</pre>}
      {output && <pre tabIndex={0} aria-label="Output">{output}</pre>}
      {!output && <p className="muted">{state === 'running' ? 'Still running…' : 'No output'}</p>}
    </div>
  )
}

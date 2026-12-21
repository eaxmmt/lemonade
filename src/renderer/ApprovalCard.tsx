import type { Answer, Approval } from '../shared.ts'

interface Props {
  approval: Approval
  /** How many more come after this one. */
  waiting: number
  onAnswer: (answer: Answer) => void
}

export function ApprovalCard({ approval, waiting, onAnswer }: Props) {
  return (
    <section className="approval" role="alert" aria-label="Approval needed">
      <p>{approval.title}</p>
      <pre tabIndex={0}>{approval.detail}</pre>
      <div className="form-actions">
        {waiting > 0 && <span className="muted">{waiting} more waiting</span>}
        <button className="text-button" onClick={() => onAnswer('deny')}>
          Deny
        </button>
        <button className="primary" onClick={() => onAnswer('allow')}>
          Allow
        </button>
      </div>
    </section>
  )
}

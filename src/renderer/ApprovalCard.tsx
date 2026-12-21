import { useEffect, useState } from 'react'
import type { Answer, Approval } from '../shared.ts'

interface Props {
  approval: Approval
  /** How many more come after this one. */
  waiting: number
  onAnswer: (answer: Answer) => void
}

/** Give it the approval's ID as its key. */
export function ApprovalCard({ approval, waiting, onAnswer }: Props) {
  // The next card's buttons appear under the mouse, so a double-click could answer it unread.
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 500)
    return () => clearTimeout(timer)
  }, [])

  return (
    <section className="approval" role="alert" aria-label="Approval needed">
      <p>{approval.title}</p>
      <pre tabIndex={0}>{approval.detail}</pre>
      {approval.always && <p className="muted">Always allow covers {approval.always}</p>}
      <div className="form-actions">
        {waiting > 0 && <span className="muted">{waiting} more waiting</span>}
        <button className="text-button" onClick={() => ready && onAnswer('deny')}>
          Deny
        </button>
        {approval.always && (
          <button className="text-button" onClick={() => ready && onAnswer('always')}>
            Always allow in this thread
          </button>
        )}
        <button className="primary" onClick={() => ready && onAnswer('allow')}>
          Allow
        </button>
      </div>
    </section>
  )
}

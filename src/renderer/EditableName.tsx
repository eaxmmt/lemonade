import { useRef, useState, type ReactNode } from 'react'
import { Icon } from './icons.tsx'

interface Props {
  className: string
  name: string
  title: string
  /** Set on rows that open and close. */
  expanded?: boolean
  /** Set on the selected row. */
  current?: boolean
  onClick: () => void
  onRename: (name: string) => Promise<boolean>
  /** More buttons, shown on hover next to Rename. */
  children: ReactNode
}

/** A sidebar row that can be renamed with its pencil, a double-click or F2. */
export function EditableName({ className, name, title, expanded, current, onClick, onRename, children }: Props) {
  const [editing, setEditing] = useState(false)
  const cancelled = useRef(false)

  function edit(): void {
    cancelled.current = false
    setEditing(true)
  }

  async function finish(value: string): Promise<void> {
    const next = value.trim()
    if (!cancelled.current && next && next !== name) await onRename(next)
    setEditing(false)
  }

  if (editing) {
    return (
      <div className={`row ${className}`}>
        <input
          autoFocus
          aria-label={`Rename ${name}`}
          defaultValue={name}
          onFocus={(event) => event.target.select()}
          onBlur={(event) => finish(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') cancelled.current = true
            if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
          }}
        />
      </div>
    )
  }

  return (
    <div className={`row ${className}`}>
      <button
        className="row-name"
        title={title}
        aria-expanded={expanded}
        aria-current={current}
        onClick={(event) => {
          // The second click of a double-click is a rename, not another toggle.
          if (event.detail < 2) onClick()
        }}
        onDoubleClick={edit}
        onKeyDown={(event) => event.key === 'F2' && edit()}
      >
        {expanded !== undefined && <Icon name="chevron" />}
        <span className="truncate">{name}</span>
      </button>
      <span className="row-actions">
        <button className="icon-button" title="Rename" aria-label={`Rename ${name}`} onClick={edit}>
          <Icon name="pencil" />
        </button>
        {children}
      </span>
    </div>
  )
}

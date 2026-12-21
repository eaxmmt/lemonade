import { useRef } from 'react'
import { ACCESS, type Access } from '../shared.ts'
import { Icon } from './icons.tsx'

interface Props {
  access: Access
  /** The name of the thread's provider. */
  provider: string
  /** It can't change during a turn. */
  working: boolean
  onChange: (access: Access) => void
}

const NAMES: Record<Access, string> = { ask: 'Asks first', auto: 'Auto', full: 'Full access' }

const about = (provider: string): Record<Access, string> => ({
  ask: `${provider} asks before editing or running commands, unless its own settings allow it.`,
  auto: 'A model checks each action and lets safe ones through. You may be asked about the rest.',
  full: `${provider} edits and runs anything on this PC without asking.`,
})

/** The composer's access button, and the menu it opens. */
export function AccessPicker({ access, provider, working, onChange }: Props) {
  const menu = useRef<HTMLDivElement>(null)
  const details = about(provider)

  function pick(next: Access): void {
    menu.current?.hidePopover()
    if (next !== access) onChange(next)
  }

  return (
    <>
      <button
        type="button"
        className={`access-button access-${access}`}
        title={working ? 'Access can be changed once this turn ends' : details[access]}
        disabled={working}
        popoverTarget="access-menu"
      >
        <Icon name="shield" />
        {NAMES[access]}
      </button>
      <div ref={menu} id="access-menu" className="access-menu" popover="auto" role="dialog" aria-label="Access">
        {ACCESS.map((option) => (
          <button key={option} type="button" aria-pressed={option === access} onClick={() => pick(option)}>
            <span>{NAMES[option]}</span>
            {option === access && <Icon name="check" />}
            <span className="muted">{details[option]}</span>
          </button>
        ))}
      </div>
    </>
  )
}

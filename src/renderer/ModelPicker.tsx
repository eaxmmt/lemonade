import { useRef, useState, type KeyboardEvent } from 'react'
import type { Effort } from '../shared.ts'
import { Icon, ProviderIcon } from './icons.tsx'
import {
  EFFORTS,
  listModels,
  loadStarred,
  PROVIDERS,
  saveStarred,
  type Choice,
  type Model,
  type Provider,
} from './models.ts'

interface Props {
  choice: Choice
  /** The only provider the thread can use, or null for any. */
  only: Provider | null
  onChange: (choice: Choice) => void
}

/** The composer's model button, and the menu it opens. */
export function ModelPicker({ choice, only, onChange }: Props) {
  const menu = useRef<HTMLDivElement>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  const [tab, setTab] = useState<Provider | 'starred'>(choice.model.provider)
  const [search, setSearch] = useState('')
  const [showOlder, setShowOlder] = useState(false)
  const [starred, setStarred] = useState(loadStarred)

  const found = listModels(tab, search, starred, only)
  const all = showOlder || tab === 'starred' || search.trim() !== ''
  const models = all ? found : found.filter((model) => !model.older || model.id === choice.model.id)

  function pick(model: Model): void {
    onChange({ ...choice, model })
    menu.current?.hidePopover()
  }

  function toggleStar(id: string): void {
    const next = starred.includes(id) ? starred.filter((other) => other !== id) : [...starred, id]
    saveStarred(next)
    setStarred(next)
  }

  function openTab(next: Provider | 'starred'): void {
    setTab(next)
    setSearch('')
    setShowOlder(false)
  }

  function onKeyDown(event: KeyboardEvent): void {
    const shortcut = event.ctrlKey && /^[1-9]$/.test(event.key)
    const enter = event.key === 'Enter' && event.target === searchBox.current
    if (!shortcut && !enter) return
    // Enter would send the message.
    event.preventDefault()
    const model = models[shortcut ? Number(event.key) - 1 : 0]
    if (model && !event.nativeEvent.isComposing) pick(model)
  }

  const shortName = choice.model.name.replace('Claude ', '')

  return (
    <>
      <button type="button" className="model-button" title="Model and reasoning" popoverTarget="model-menu">
        <ProviderIcon provider={choice.model.provider} />
        <span className="truncate">{shortName}</span>
        <span>{EFFORTS[choice.effort]}</span>
      </button>
      <div
        ref={menu}
        id="model-menu"
        className="model-menu"
        popover="auto"
        role="dialog"
        aria-label="Model and reasoning"
        onKeyDown={onKeyDown}
        onToggle={(event) => {
          if (event.newState !== 'open') return
          openTab(choice.model.provider)
          searchBox.current?.focus()
        }}
      >
        <div className="model-tabs">
          <button
            type="button"
            title="Starred"
            aria-label="Starred"
            aria-pressed={tab === 'starred'}
            onClick={() => openTab('starred')}
          >
            <Icon name="star" />
          </button>
          {(only ? [only] : (Object.keys(PROVIDERS) as Provider[])).map((provider) => (
            <button
              key={provider}
              type="button"
              title={PROVIDERS[provider]}
              aria-label={PROVIDERS[provider]}
              aria-pressed={tab === provider}
              onClick={() => openTab(provider)}
            >
              <ProviderIcon provider={provider} />
            </button>
          ))}
        </div>
        <div className="model-list">
          <label className="model-search">
            <Icon name="search" />
            <input
              ref={searchBox}
              aria-label="Search models"
              placeholder="Search models…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {models.map((model, index) => {
            const isStarred = starred.includes(model.id)
            const current = model.id === choice.model.id
            return (
              <div key={model.id} className={`model-row${current ? ' selected' : ''}`}>
                <button type="button" className="model-name" aria-pressed={current} onClick={() => pick(model)}>
                  <ProviderIcon provider={model.provider} />
                  <span className="truncate">{model.name}</span>
                  {current && <Icon name="check" />}
                </button>
                <button
                  type="button"
                  className="icon-button star"
                  title={isStarred ? 'Unstar' : 'Star'}
                  aria-label={`Star ${model.name}`}
                  aria-pressed={isStarred}
                  onClick={() => toggleStar(model.id)}
                >
                  <Icon name="star" />
                </button>
                {index < 9 && <kbd>Ctrl+{index + 1}</kbd>}
              </div>
            )
          })}
          {models.length === 0 && (
            <p className="muted">{search.trim() ? 'No models match.' : 'Star a model to keep it here.'}</p>
          )}
          {models.length < found.length && (
            <button type="button" className="show-more" onClick={() => setShowOlder(true)}>
              Show more
            </button>
          )}
        </div>
        <div className="effort-list">
          <p>
            <span>Reasoning</span>
            <span className="muted truncate">{shortName}</span>
          </p>
          {(Object.keys(EFFORTS) as Effort[]).map((effort) => (
            <button
              key={effort}
              type="button"
              aria-pressed={effort === choice.effort}
              onClick={() => onChange({ ...choice, effort })}
            >
              {EFFORTS[effort]}
              {effort === choice.effort && <Icon name="check" />}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

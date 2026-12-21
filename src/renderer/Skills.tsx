import { useCallback, useEffect, useState, type SubmitEvent } from 'react'
import type { Skill } from '../shared.ts'
import { Icon } from './icons.tsx'

interface Props {
  run: (change: () => Promise<unknown>) => Promise<boolean>
  /** Loads without touching an error that's about something else. */
  load: (read: () => Promise<unknown>) => void
  onClose: () => void
}

/** The skills agents can use. They're files, so they're written in the user's own editor. */
export function Skills({ run, load, onClose }: Props) {
  const [found, setFound] = useState<{ folder: string; skills: Skill[] }>()
  const [adding, setAdding] = useState(false)

  const refresh = useCallback(() => load(async () => setFound(await window.lemonade.getSkills())), [load])
  // They change outside Lemonade, so look again on coming back.
  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])

  const open = (file: string) => run(() => window.lemonade.openFile(found!.folder, file, null))

  return (
    <section className="settings" aria-label="Skills">
      <div>
        <header>
          <h2>Skills</h2>
          <button className="text-button" disabled={!found} onClick={() => open(found!.folder)}>
            <Icon name="folder" /> Open folder
          </button>
          <button className="primary" disabled={!found || adding} onClick={() => setAdding(true)}>
            New skill
          </button>
          <button className="icon-button" title="Close skills" aria-label="Close skills" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <p className="skills-about">Instructions for one kind of work. Every thread knows this list, and its agent reads a skill when it fits what you ask.</p>
        {adding && (
          <NewSkill
            onClose={() => setAdding(false)}
            onCreate={(title, description) =>
              run(async () => {
                const file = await window.lemonade.createSkill(title, description)
                setAdding(false)
                refresh()
                await window.lemonade.openFile(found!.folder, file, null)
              })
            }
          />
        )}
        {found?.skills.length === 0 && <p className="muted">No skills yet.</p>}
        {found?.skills.map((skill) => (
          <button key={skill.file} className="skill" title={`Edit ${skill.file}`} onClick={() => open(skill.file)}>
            <Icon name="book" />
            <span>
              <strong>{skill.name}</strong>
              {skill.description ? <span>{skill.description}</span> : <span className="warning">Add a description, so agents know when to use it.</span>}
            </span>
            <Icon name="pencil" />
          </button>
        ))}
      </div>
    </section>
  )
}

interface NewProps {
  onCreate: (title: string, description: string) => Promise<boolean>
  onClose: () => void
}

function NewSkill({ onCreate, onClose }: NewProps) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')

  function submit(event: SubmitEvent): void {
    event.preventDefault()
    void onCreate(title, description)
  }

  return (
    <form className="new-group new-skill" onSubmit={submit} onKeyDown={(event) => event.key === 'Escape' && onClose()}>
      <input autoFocus aria-label="Skill name" placeholder="Name, such as Pet models" value={title} onChange={(event) => setTitle(event.target.value)} />
      <input
        aria-label="When to use it"
        placeholder="When to use it, such as: Making pets in our cute, low-poly style"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
      />
      <div className="form-actions">
        <button type="button" className="text-button" onClick={onClose}>
          Cancel
        </button>
        <button className="primary" disabled={!title.trim() || !description.trim()}>
          Create and edit
        </button>
      </div>
    </form>
  )
}

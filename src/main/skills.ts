import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Skill } from '../shared.ts'

/** Longer descriptions are cut, because every thread gets all of them. */
const MAX_DESCRIPTION = 500

/** What a turn needs to know about skills. */
export interface Skills {
  /** Agents may read what's in it without asking. */
  folder: string
  /** What to tell the agent. */
  about: string
}

/**
 * Instructions for kinds of work, each a folder with a SKILL.md, as Claude Code and Codex have them. Agents are told
 * what there is, and read one when it fits. `starters` are written by name the first time only, so deleted ones stay away.
 */
export function createSkills(folder: string, starters: Record<string, string>) {
  if (!existsSync(folder)) for (const [name, text] of Object.entries(starters)) write(name, text)

  function write(name: string, text: string): string {
    const file = path.join(folder, name, 'SKILL.md')
    mkdirSync(path.dirname(file), { recursive: true })
    // Never over one that's there.
    writeFileSync(file, text, { flag: 'wx' })
    return file
  }

  function list(): Skill[] {
    if (!existsSync(folder)) return []
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap(({ name }) => {
        const file = path.join(folder, name, 'SKILL.md')
        try {
          return [{ name, file, ...readHeader(readFileSync(file, 'utf8')) }]
        } catch {
          // Not a skill, or not one yet.
          return []
        }
      })
  }

  return {
    getSkills(): { folder: string; skills: Skill[] } {
      // So it can be opened, even if it was deleted.
      mkdirSync(folder, { recursive: true })
      return { folder, skills: list() }
    },

    /** Returns its file, which still needs its instructions. */
    createSkill(title: string, description: string): string {
      const name = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
      if (!name) throw new Error('Give the skill a name with letters or numbers.')
      if (!description.trim()) throw new Error('Say when agents should use the skill.')
      if (existsSync(path.join(folder, name))) throw new Error(`There's already a skill called ${name}.`)
      // YAML can read text in JSON's quotes.
      return write(name, `---\nname: ${name}\ndescription: ${JSON.stringify(description.trim())}\n---\n\n# ${title.trim()}\n\nWrite what agents should do here.\n`)
    },

    /** For each turn, so changes count from the next message. */
    describeSkills(): Skills {
      const skills = list().map(({ name, description, file }) => `- ${name}: ${description || '(no description)'} File: ${file}`)
      const found = skills.length > 0
        ? `The user keeps skills in Lemonade: instructions for kinds of work. Before starting work that one of these fits, read its file and follow it. Skip those that don't fit.\n\n${skills.join('\n')}\n\n`
        : ''
      return {
        folder,
        about: `${found}Only if the user asks for a new Lemonade skill, make a folder for it in ${folder}, with a SKILL.md that starts with a name and a one-line description of when to use it, between --- lines.`,
      }
    },
  }
}

/** What a SKILL.md says about itself between its --- lines. Only knows the parts of YAML that skills use. */
export function readHeader(text: string): { name?: string; description: string } {
  const header = /^\uFEFF?---[ \t]*\r?\n([^]*?)\r?\n---/.exec(text)?.[1] ?? ''
  const read = (key: string) => {
    // Indented lines carry on the one before.
    const value = new RegExp(`^${key}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)`, 'm').exec(header)?.[1] ?? ''
    return unquote(value.replace(/^[>|][+-]?[ \t]*(?=\r?\n)/, '').replace(/\s+/g, ' ').trim())
  }
  const name = read('name')
  const description = read('description')
  return {
    ...(name && { name }),
    description: description.length > MAX_DESCRIPTION ? `${description.slice(0, MAX_DESCRIPTION).toWellFormed()}…` : description,
  }
}

function unquote(text: string): string {
  if (/^'.*'$/.test(text)) return text.slice(1, -1).replaceAll("''", "'")
  if (!/^".*"$/.test(text)) return text
  try {
    return String(JSON.parse(text))
  } catch {
    return text.slice(1, -1)
  }
}

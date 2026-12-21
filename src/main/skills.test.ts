import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import { createSkills, readHeader } from './skills.ts'

function open(t: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), 'lemonade-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const folder = path.join(root, 'skills')
  const start = () => createSkills(folder, { doors: '---\nname: doors\ndescription: Making doors.\n---\n\nHinges.' })
  return { folder, start }
}

test('starters are only written the first time, so changed and deleted ones stay that way', (t) => {
  const { folder, start } = open(t)
  assert.deepEqual(start().getSkills().skills, [{ name: 'doors', description: 'Making doors.', file: path.join(folder, 'doors', 'SKILL.md') }])
  rmSync(path.join(folder, 'doors'), { recursive: true })
  assert.deepEqual(start().getSkills().skills, [])
})

test('a new skill reaches the next turn, and never replaces another', (t) => {
  const { folder, start } = open(t)
  const skills = start()
  const file = skills.createSkill(' Pet Models! ', 'Making pets: "cute" ones')
  assert.equal(file, path.join(folder, 'pet-models', 'SKILL.md'))
  assert.deepEqual(readHeader(readFileSync(file, 'utf8')), { name: 'pet-models', description: 'Making pets: "cute" ones' })
  const { about } = skills.describeSkills()
  assert(about.includes(`- pet-models: Making pets: "cute" ones File: ${file}`))
  assert(about.includes('- doors: Making doors.'))
  assert.throws(() => skills.createSkill('pet models', 'x'), /already/)
  assert.throws(() => skills.createSkill('../..', 'x'), /name/)
  assert.throws(() => skills.createSkill('Cars', ' '), /when/)
})

test("folders that aren't skills are left out, and a deleted folder comes back", (t) => {
  const { folder, start } = open(t)
  const skills = start()
  mkdirSync(path.join(folder, 'empty'))
  writeFileSync(path.join(folder, 'notes.md'), 'x')
  assert.equal(skills.getSkills().skills.length, 1)
  rmSync(folder, { recursive: true })
  assert.doesNotMatch(skills.describeSkills().about, /File:/)
  assert.deepEqual(skills.getSkills().skills, [])
  assert(existsSync(folder))
})

test("reads the ways skills from elsewhere write their header", () => {
  assert.deepEqual(readHeader("---\r\nname: 'a'\r\ndescription: >-\r\n  Two\r\n  lines\r\nlicense: MIT\r\n---\r\n"), { name: 'a', description: 'Two lines' })
  assert.deepEqual(readHeader("---\ndescription: 'It''s here'\n---\n"), { description: "It's here" })
  assert.deepEqual(readHeader('# No header\ndescription: x'), { description: '' })
  assert.equal(readHeader(`---\ndescription: ${'a'.repeat(600)}\n---\n`).description.length, 501)
})

test('the skills that come with Lemonade say what they are for', () => {
  const folder = path.join(import.meta.dirname, '../../resources/skills')
  for (const file of readdirSync(folder)) {
    const { name, description } = readHeader(readFileSync(path.join(folder, file), 'utf8'))
    assert.equal(`${name}.md`, file)
    assert(description)
  }
})

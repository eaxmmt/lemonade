import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attachNote, notesFor, removeNotes, withNotes } from './notes.ts'

test('attachments are per-thread snapshots and sending only clears the versions sent', () => {
  const note = { root: 'private', file: 'Work/Test.md', text: 'first' }
  attachNote('one', note)
  const sent = notesFor('one')
  attachNote('one', { ...note, text: 'second' })
  removeNotes('one', sent)
  assert.deepEqual(notesFor('two'), [])
  assert.deepEqual(notesFor('one'), [{ ...note, text: 'second' }])
  removeNotes('one', notesFor('one'))
  assert.deepEqual(notesFor('one'), [])
})

test('note context uses relative paths and preserves inner code fences', () => {
  const note = { root: 'private', file: 'Test.md', text: '```lua\nprint(1)\n```' }
  assert.equal(withNotes('Read', [note]), 'Read\n\nObsidian reference — Test.md\n````markdown\n' + note.text + '\n````')
  assert.equal(withNotes('Hi', []), 'Hi')
})

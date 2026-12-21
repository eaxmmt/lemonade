import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nestNotes } from './nestNotes.ts'

test('notes are nested in their folders, in order of name', () => {
  assert.deepEqual(nestNotes(['Welcome.md', 'Games/Obby/Day 10.md', 'Games/Obby/Day 2.md', 'art/Ideas.md', 'Games/Plan.md']), {
    name: '',
    path: '',
    notes: ['Welcome.md'],
    folders: [
      { name: 'art', path: 'art', folders: [], notes: ['art/Ideas.md'] },
      {
        name: 'Games',
        path: 'Games',
        notes: ['Games/Plan.md'],
        folders: [{ name: 'Obby', path: 'Games/Obby', folders: [], notes: ['Games/Obby/Day 2.md', 'Games/Obby/Day 10.md'] }],
      },
    ],
  })
})

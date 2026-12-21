import assert from 'node:assert/strict'
import { test } from 'node:test'
import { zoomFor } from './zoomKeys.ts'

const press = (key: string, more = {}) => ({ type: 'keyDown', key, control: true, alt: false, meta: false, ...more })

test('Ctrl with plus, minus or zero zooms, up to a limit', () => {
  assert.equal(zoomFor(press('='), 0), 0.5)
  assert.equal(zoomFor(press('+'), 0.5), 1)
  assert.equal(zoomFor(press('-'), 0), -0.5)
  assert.equal(zoomFor(press('0'), 2), 0)
  assert.equal(zoomFor(press('+'), 3), 3)
  assert.equal(zoomFor(press('-'), -1.5), -1.5)
})

test('other keys are left alone', () => {
  assert.equal(zoomFor(press('a'), 0), null)
  assert.equal(zoomFor(press('+', { control: false }), 0), null)
  assert.equal(zoomFor(press('-', { alt: true }), 0), null)
  assert.equal(zoomFor(press('-', { type: 'keyUp' }), 0), null)
})

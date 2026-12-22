import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getModels, listModels, loadChoice, saveModels, updateChoice } from './models.ts'

const saved = new Map<string, string>()
globalThis.localStorage = {
  getItem: (key: string) => saved.get(key) ?? null,
  setItem: (key: string, value: string) => void saved.set(key, value),
} as Storage

const names = (provider: 'claude' | 'codex' | 'antigravity') => listModels(getModels(), provider, '', []).map(({ name }) => name)

test('what an agent offers replaces only its own built-in models', () => {
  const codex = names('codex')
  assert(codex.length > 0)
  const opus = { id: 'claude-opus-9', name: 'Opus 9', older: false }
  saveModels('claude', [opus, opus, { id: 'claude-opus-8', name: 'Opus 8', older: true }])
  assert.deepEqual(names('claude'), ['Claude Opus 9', 'Claude Opus 8'])
  assert.deepEqual(names('codex'), codex)
  assert.equal(loadChoice(null).model.id, 'claude-opus-9')
  assert.equal(JSON.parse(saved.get('models')!).claude.length, 2)
})

test('an agent that says nothing keeps its models', () => {
  const before = names('codex')
  saveModels('codex', [])
  assert.deepEqual(names('codex'), before)
})

test('what was picked follows what its provider offers now', () => {
  const pick = (id: string) => updateChoice({ model: { id, name: 'Old name', provider: 'codex' }, effort: 'high' })
  saveModels('codex', [{ id: 'gpt-9', name: 'GPT-9', older: false }, { id: 'gpt-8', name: 'GPT-8', older: true }])
  assert.deepEqual([pick('gpt-8').model.name, pick('gone').model.id, pick('gone').effort], ['GPT-8', 'gpt-9', 'high'])
})

test("Antigravity's copies of other providers' models are left out", () => {
  saveModels('antigravity', [
    { id: 'gemini-9-neon', name: 'Gemini 9 Neon', older: false },
    { id: 'claude-opus-9', name: 'Claude Opus 9', older: false },
  ])
  assert.deepEqual(names('antigravity'), ['Gemini 9 Neon'])
})

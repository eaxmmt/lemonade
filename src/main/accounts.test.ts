import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { createAccounts, findLink, readLogin } from './accounts.ts'

const nobody = { account: null, plan: null }
const said = (code: number, output: string, errors: string) => ({ code, output, errors })
const page = 'https://auth.openai.com/oauth/authorize?abc'

test('says how Codex is signed in, without showing keys', () => {
  assert.deepEqual(readLogin('codex', said(0, '', 'Logged in using ChatGPT')), { ...nobody, state: 'signedIn', plan: 'ChatGPT' })
  const key = readLogin('codex', said(0, '', 'Logged in using an API key - sk-proj-***ABCDE'))
  assert.deepEqual(key, { ...nobody, state: 'signedIn', plan: 'API key' })
  assert.equal(readLogin('codex', said(1, '', 'WARNING: proceeding anyway\r\nNot logged in')).state, 'signedOut')
  assert.equal(readLogin('codex', said(101, '', 'panicked')).state, 'unknown')
})

test('says who is signed in to Antigravity', () => {
  assert.deepEqual(readLogin('antigravity', said(0, 'Signed in as dev@example.com (Google OAuth).\n', '')), {
    state: 'signedIn',
    account: 'dev@example.com',
    plan: 'Google account',
  })
  assert.equal(readLogin('antigravity', said(1, '', '')).state, 'signedOut')
  assert.equal(readLogin('antigravity', said(2, '', 'unknown flag')).state, 'unknown')
})

test("only a whole link to the agent's own maker is a sign-in page", () => {
  assert.equal(findLink('codex', `http://localhost:1455\n${page}\n`), page)
  assert.equal(findLink('codex', page), undefined)
  assert.equal(findLink('antigravity', `${page}\n`), undefined)
  assert.equal(findLink('codex', 'https://openai.com.example.com/\n'), undefined)
})

/** Accounts with a script in place of every agent. */
function accountsWith(script: string) {
  const opened: string[] = []
  const getClaude = async () => ({ status: 'ready' as const, email: null, plan: null })
  const start = () => spawn(process.execPath, ['-e', script])
  return { opened, ...createAccounts(getClaude, async (url) => void opened.push(url), start) }
}

test('a sign-in can show its page again and be cancelled', async () => {
  const accounts = accountsWith(`console.error('${page}\\n'); setInterval(() => {}, 1000)`)
  const signedIn = accounts.signInAgent('codex')
  while (!accounts.opened.length) {
    await accounts.openAgentSignInPage('codex').catch(() => new Promise((resolve) => setTimeout(resolve, 10)))
  }
  assert.deepEqual(accounts.opened, [page])
  accounts.cancelAgentSignIn('codex')
  await signedIn
  await assert.rejects(accounts.openAgentSignInPage('codex'), /isn't ready/)
})

test('a sign-in or sign-out that fails says why', async () => {
  const accounts = accountsWith(`console.error('Starting\\nNo internet.'); process.exitCode = 1`)
  await assert.rejects(accounts.signInAgent('antigravity'), /^Error: No internet\.$/)
  await assert.rejects(accounts.signOutAgent('antigravity'), /No internet\./)
})

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { createSetup } from './setup.ts'

const page = 'https://claude.ai/oauth/authorize?abc'

/** Sets up with a script in place of Claude Code. */
function setupWith(script: string) {
  const opened: string[] = []
  const setup = createSetup(
    (url) => opened.push(url),
    () => spawn(process.execPath, ['-e', script]),
  )
  return { ...setup, opened }
}

/** Waits for the page, then accepts only the code "good#code". */
const login = `
  console.log("If the browser didn't open, visit:\\n${page}\\nPaste code here")
  process.stdin.on('data', (code) => {
    if (String(code) === 'good#code\\n') process.exit(0)
    console.error("That code wasn't accepted.")
    process.exit(1)
  })`

async function openPage(setup: ReturnType<typeof setupWith>): Promise<void> {
  while (!setup.opened.length) {
    try {
      setup.openSignInPage()
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }
}

test('Claude is missing, signed out or ready', async () => {
  assert.equal(await createSetup(() => {}, () => null).getClaudeStatus(), 'missing')
  // Claude Code also exits with 1 when signed out.
  const signedOut = setupWith(`console.log('{"loggedIn": false}'); process.exitCode = 1`)
  assert.equal(await signedOut.getClaudeStatus(), 'signedOut')
  assert.equal(await setupWith(`console.log('{"loggedIn": true}')`).getClaudeStatus(), 'ready')
  assert.equal(await setupWith(`console.log('unknown command')`).getClaudeStatus(), 'ready')
})

test('signing in opens the page again and takes its code', async () => {
  const setup = setupWith(login)
  const signedIn = setup.signIn()
  await openPage(setup)
  assert.deepEqual(setup.opened, [page])
  assert.throws(() => setup.sendSignInCode('good'), /whole code/)
  setup.sendSignInCode(' good#code ')
  await signedIn
})

test('a refused code rejects with the reason', async () => {
  const setup = setupWith(login)
  const signedIn = setup.signIn()
  setup.sendSignInCode('bad#code')
  await assert.rejects(signedIn, /wasn't accepted/)
})

test('cancelling a sign-in is not a failure', async () => {
  const setup = setupWith(login)
  const signedIn = setup.signIn()
  setup.cancelSignIn()
  await signedIn
  assert.throws(() => setup.openSignInPage(), /isn't ready/)
})

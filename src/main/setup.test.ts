import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { createInstaller, createSetup, findSignInPage } from './setup.ts'

const page = 'https://claude.ai/oauth/authorize?abc'

/** Sets up with a script in place of Claude Code. It gets the same arguments. */
function setupWith(script: string) {
  const opened: string[] = []
  const setup = createSetup(
    async (url) => void opened.push(url),
    (args) => spawn(process.execPath, ['-e', script, '--', ...args]),
  )
  return { ...setup, opened }
}

/** Shows the page, then accepts only the code "good". */
const login = (loggedIn = true) => `
  if (process.argv.includes('status')) console.log('{"loggedIn": ${loggedIn}}')
  else {
    console.log("If the browser didn't open, visit:\\n${page}\\nPaste code here")
    process.stdin.on('data', (code) => {
      if (String(code) === 'good\\n') process.exit(0)
      console.error("That code wasn't accepted.")
      process.exit(1)
    })
  }`

async function untilOpened(setup: ReturnType<typeof setupWith>): Promise<void> {
  while (!setup.opened.length) await new Promise((resolve) => setTimeout(resolve, 10))
}

test('Claude is missing, signed out or ready', async () => {
  const nobody = { email: null, plan: null }
  assert.deepEqual(await createSetup(async () => {}, () => null).getClaude(), { status: 'missing', ...nobody })
  // Claude Code also exits with 1 when signed out.
  const signedOut = setupWith(`console.log('{"loggedIn": false}'); process.exitCode = 1`)
  assert.deepEqual(await signedOut.getClaude(), { status: 'signedOut', ...nobody })
  assert.deepEqual(await setupWith(`console.log('unknown command')`).getClaude(), { status: 'ready', ...nobody })
})

test('the account says who is signed in and on which plan', async () => {
  const account = (status: object) => setupWith(`console.log('${JSON.stringify({ loggedIn: true, ...status })}')`).getClaude()
  assert.deepEqual(await account({ authMethod: 'claude.ai', email: 'a@example.com', subscriptionType: 'pro' }), {
    status: 'ready',
    email: 'a@example.com',
    plan: 'Claude Pro',
  })
  assert.deepEqual(await account({ authMethod: 'api_key' }), { status: 'ready', email: null, plan: 'API key' })
})

test('signing out has to leave Claude Code signed out', async () => {
  const logout = (loggedIn: boolean, code = 0) => `
    if (process.argv.includes('status')) console.log('{"loggedIn": ${loggedIn}}')
    else process.exitCode = ${code}`
  await setupWith(logout(false)).signOut()
  await assert.rejects(setupWith(logout(true)).signOut(), /signed in another way/)
  await assert.rejects(setupWith(logout(true, 1)).signOut(), /couldn't sign out/)
})

test('only a whole link to an Anthropic page is a sign-in page', () => {
  assert.equal(findSignInPage(`visit: \x1b[4m${page}\x1b[0m.\n`), page)
  assert.equal(findSignInPage(`\x1b]8;;${page}\x07${page}\x1b]8;;\x07\n`), page)
  assert.equal(findSignInPage(`https://example.com/help\n${page}\n`), page)
  assert.equal(findSignInPage(page), undefined)
  assert.equal(findSignInPage('https://notclaude.ai/oauth\n'), undefined)
  assert.equal(findSignInPage('https://claude.ai.example.com/oauth\n'), undefined)
  assert.equal(findSignInPage('https://claude.ai@example.com/oauth\n'), undefined)
})

test('signing in opens the page and takes its code once', async () => {
  const setup = setupWith(login())
  const signedIn = setup.signIn('claudeai', false)
  await untilOpened(setup)
  await setup.openSignInPage()
  assert.deepEqual(setup.opened, [page, page])
  assert.throws(() => setup.sendSignInCode('two words'), /Copy the code/)
  setup.sendSignInCode(' good ')
  assert.throws(() => setup.sendSignInCode('good'), /already sent/)
  await signedIn
  assert.throws(() => setup.sendSignInCode('good'), /has ended/)
})

test('a refused code rejects with the reason', async () => {
  const setup = setupWith(login())
  const signedIn = setup.signIn('claudeai', false)
  setup.sendSignInCode('bad')
  await assert.rejects(signedIn, /wasn't accepted/)
})

test('finishing without being signed in is a failure', async () => {
  const setup = setupWith(login(false))
  const signedIn = setup.signIn('claudeai', false)
  setup.sendSignInCode('good')
  await assert.rejects(signedIn, /still isn't signed in/)
})

test('signing in passes on the method and the terminal', async () => {
  const started: unknown[] = []
  const setup = createSetup(
    async () => {},
    (args, inTerminal) => {
      started.push([args.join(' '), inTerminal])
      return spawn(process.execPath, ['-e', `console.log('{"loggedIn": true}')`])
    },
  )
  await setup.signIn('console', true)
  await setup.signIn('sso', false)
  await assert.rejects(setup.signIn('sso & calc' as 'sso', true), /way to sign in/)
  assert.deepEqual(started, [
    ['auth login --console', true],
    ['auth status --json', undefined],
    ['auth login --sso', false],
    ['auth status --json', undefined],
  ])
})

test('cancelling a sign-in is not a failure', async () => {
  const setup = setupWith(login())
  const signedIn = setup.signIn('claudeai', false)
  await untilOpened(setup)
  setup.cancelSignIn()
  await signedIn
  await assert.rejects(setup.openSignInPage(), /isn't ready/)
})

const node = (script: string) => () => spawn(process.execPath, ['-e', script])
const forever = node('setInterval(() => {}, 1000)')

test('an install has to leave a Claude Code that starts', async () => {
  // More output than a pipe holds, so it only ends if all of it is read.
  const noisy = node(`process.stdout.write('x'.repeat(2_000_000))`)
  await createInstaller(noisy, node('')).installAgent('claude')
  await assert.rejects(createInstaller(noisy, () => null).installAgent('claude'), /isn't there/)
  await assert.rejects(createInstaller(noisy, node('process.exit(1)')).installAgent('claude'), /doesn't start/)
  const offline = node(`console.error('No internet.'); process.exitCode = 1`)
  await assert.rejects(createInstaller(offline, node('')).installAgent('claude'), /couldn't be installed. No internet./)
})

test('an install can be cancelled, and stops when it takes too long', async () => {
  const installer = createInstaller(forever, () => null)
  const installed = installer.installAgent('claude')
  await assert.rejects(installer.installAgent('claude'), /already being installed/)
  installer.cancelInstall()
  await installed
  await assert.rejects(createInstaller(forever, () => null, 50).installAgent('claude'), /took too long/)
})

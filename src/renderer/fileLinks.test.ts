import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileLink } from './fileLinks.ts'

test('reads every way agents link to files', () => {
  const links: [string, string, number | null][] = [
    ['src/a.ts', 'src/a.ts', null],
    ['a.ts:12', 'a.ts', 12],
    ['Makefile:12', 'Makefile', 12],
    ['C:/obby/a.ts:12:5', 'C:/obby/a.ts', 12],
    ['C:%5Cobby%5Ca.ts', 'C:\\obby\\a.ts', null],
    ['/C:/my%20obby/a.ts#L4-L9', 'C:/my obby/a.ts', 4],
    ['/c/obby/a.ts:3-8', 'c:/obby/a.ts', 3],
    ['file:///C:/obby/100%.ts', 'C:/obby/100%.ts', null],
  ]
  for (const [href, file, line] of links) assert.deepEqual(readFileLink(href), { file, line }, href)
})

test('other links are not files', () => {
  for (const href of ['', '#top', 'http://example.com', 'https://example.com/a.ts:1', 'mailto:a@b.c']) {
    assert.equal(readFileLink(href), null, href)
  }
})

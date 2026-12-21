export interface FileLink {
  file: string
  line: number | null
}

/** Reads a link such as src/a.ts:12, /C:/obby/a.ts#L12 or file:///C:/obby/a.ts. Null if it isn't to a file. */
export function readFileLink(href: string): FileLink | null {
  // A colon before a number starts a line, as in Makefile:12.
  if (!href || href.startsWith('#') || /^(?!file:)[a-z][a-z\d+-]+:(?!\d)/i.test(href)) return null
  const [, target = '', colon, hash] = /^(.*?)(?::(\d+)(?:[:-]\d+)?|#L?(\d+)(?:C\d+)?(?:-L?\d+(?:C\d+)?)?)?$/is.exec(href)!
  const file = decode(target)
    .replace(/^file:\/\//i, '')
    // Git Bash writes C:\ as /c/.
    .replace(/^\/([a-z]):?\//i, '$1:/')
  return { file, line: Number(colon ?? hash) || null }
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

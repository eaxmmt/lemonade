import { createHighlighterCore, type LanguageInput } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import type { Language } from './languages.ts'

/** Each language's grammar, loaded once it's needed. */
export const GRAMMARS = {
  bash: () => import('shiki/langs/bash.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  gdresource: () => import('shiki/langs/gdresource.mjs'),
  gdscript: () => import('shiki/langs/gdscript.mjs'),
  gdshader: () => import('shiki/langs/gdshader.mjs'),
  glsl: () => import('shiki/langs/glsl.mjs'),
  hlsl: () => import('shiki/langs/hlsl.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  ini: () => import('shiki/langs/ini.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  luau: () => import('shiki/langs/luau.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  powershell: () => import('shiki/langs/powershell.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  razor: () => import('shiki/langs/razor.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  scss: () => import('shiki/langs/scss.mjs'),
  shaderlab: () => import('shiki/langs/shaderlab.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
} satisfies Record<string, LanguageInput>

/** What each part of the code is, by the names that grammars use. Later ones win. The colors are in app.css. */
const KINDS = {
  variable: ['variable', 'meta.object-literal.key', 'support.type.property-name', 'support.variable'],
  parameter: ['variable.parameter'],
  punctuation: ['punctuation', 'meta.brace', 'keyword.operator.accessor'],
  operator: ['keyword.operator'],
  keyword: ['keyword', 'storage', 'keyword.operator.new', 'keyword.operator.expression', 'variable.language', 'punctuation.definition.keyword', 'entity.name.tag'],
  function: ['entity.name.function', 'support.function', 'variable.function'],
  type: ['entity.name.type', 'entity.name.class', 'entity.other.inherited-class', 'support.type', 'support.class', 'storage.type.primitive', 'storage.type.built-in', 'keyword.type', 'entity.name.namespace', 'entity.name.section'],
  attribute: ['entity.other.attribute-name', 'entity.name.function.decorator', 'meta.decorator'],
  constant: ['constant', 'support.constant', 'variable.other.constant'],
  number: ['constant.numeric', 'constant.language'],
  string: ['string', 'punctuation.definition.string'],
  comment: ['comment', 'punctuation.definition.comment'],
  added: ['markup.inserted'],
  removed: ['markup.deleted'],
}

export type Kind = keyof typeof KINDS
/** Some text, and what it is. Null for the rest, such as spaces. */
export type Token = [text: string, kind: Kind | null]

/** Not colors, but the names of the kinds, so CSS can color them for each theme. */
const THEME = {
  name: 'kinds',
  type: 'dark' as const,
  fg: 'none',
  bg: 'none',
  settings: Object.entries(KINDS).map(([kind, scope]) => ({ scope, settings: { foreground: kind } })),
}

// Its other engine needs WebAssembly, which the page's policy blocks.
const loading = createHighlighterCore({ themes: [THEME], langs: [], engine: createJavaScriptRegexEngine({ forgiving: true }) })

/** Tells what each part of some code is, line by line. */
export async function colorCode(lines: string[], language: Language): Promise<Token[][]> {
  const highlighter = await loading
  await highlighter.loadLanguage(GRAMMARS[language])
  const { tokens } = highlighter.codeToTokens(lines.join('\n'), { lang: language, theme: THEME.name, tokenizeMaxLineLength: 1000 })
  return tokens.map((line) => line.map(({ content, color }) => [content, color && Object.hasOwn(KINDS, color) ? (color as Kind) : null]))
}

/** The same for a diff's lines, as in a Change. They keep their sign, and those between parts have no kinds. */
export async function colorDiff(lines: string[], language: Language): Promise<Token[][]> {
  const colored = lines.map((line): Token[] => [[line, null]])
  // The old and the new code are read apart, because a string that one opens could swallow the other.
  for (const part of splitDiff(lines)) {
    const code = await colorCode(part.map((at) => lines[at]!.slice(1)), language)
    part.forEach((at, index) => (colored[at] = [[lines[at]!.slice(0, 1), null], ...code[index]!]))
  }
  return colored
}

/** The lines of the old code and those of the new, by their index, for each part of the file. */
export function splitDiff(lines: string[]): number[][] {
  const parts: number[][] = []
  let old: number[] = []
  let now: number[] = []
  const end = () => {
    // Lines that didn't change are in both. The new code goes last, so its colors stay.
    parts.push(...[old, now].filter((part) => part.length > 0))
    old = []
    now = []
  }
  lines.forEach((line, at) => {
    if (line.startsWith('@@')) return end()
    if (!line.startsWith('+')) old.push(at)
    if (!line.startsWith('-')) now.push(at)
  })
  end()
  return parts
}

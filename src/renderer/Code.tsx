import { useEffect, useMemo, useRef, useState } from 'react'
import type { Token } from './colors.ts'
import type { Language } from './languages.ts'

export interface Question {
  id: number
  lines: string[]
  language: Language
  isDiff: boolean
}

export interface Answer {
  id: number
  /** Null if it couldn't be colored. */
  tokens: Token[][] | null
}

let worker: Worker | undefined
let lastId = 0
const waiting = new Map<number, (tokens: Answer['tokens']) => void>()

/** Has the worker color some code. It starts with the first. */
function color(question: Omit<Question, 'id'>): Promise<Answer['tokens']> {
  if (!worker) {
    worker = new Worker(new URL('./colors.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data: { id, tokens } }: MessageEvent<Answer>) => {
      waiting.get(id)?.(tokens)
      waiting.delete(id)
    }
    // Code stays plain without it.
    worker.onerror = () => {
      for (const answer of waiting.values()) answer(null)
      waiting.clear()
    }
  }
  return new Promise((resolve) => {
    waiting.set(++lastId, resolve)
    worker!.postMessage({ id: lastId, ...question } satisfies Question)
  })
}

interface Colored {
  lines: string[]
  tokens: Token[][]
}

/** What was colored last, so code that shows again has its colors right away. */
const recent = new Map<string, Colored>()
const MAX_RECENT = 100

function remember(key: string, colored: Colored): void {
  recent.delete(key)
  recent.set(key, colored)
  if (recent.size > MAX_RECENT) recent.delete(recent.keys().next().value!)
}

interface Props {
  lines: string[]
  /** Null if it isn't known, and then the code stays plain. */
  language: Language | null
  isDiff?: boolean
}

/** Lines of code. They're plain until their colors arrive, and while they're being written, only the new ones are. */
export function Code({ lines, language, isDiff = false }: Props) {
  const key = useMemo(() => [language, isDiff, ...lines].join('\n'), [lines, language, isDiff])
  const [colored, setColored] = useState(() => recent.get(key))
  /** The code to color next, once the worker is done with the last. */
  const next = useRef<{ key: string; question: Omit<Question, 'id'> }>(undefined)
  const busy = useRef(false)

  useEffect(() => {
    if (!language) return
    const known = recent.get(key)
    if (known) return setColored(known)
    next.current = { key, question: { lines, language, isDiff } }
    if (busy.current) return
    busy.current = true
    void (async () => {
      let last: string | undefined
      while (next.current) {
        const { key, question } = next.current
        next.current = undefined
        const tokens = await color(question)
        if (!tokens) continue
        // What it was before more was written won't show again.
        if (last !== undefined) recent.delete(last)
        last = key
        const colored = { lines: question.lines, tokens }
        remember(key, colored)
        setColored(colored)
      }
      busy.current = false
    })()
  }, [key])

  return lines.map((line, at) => (
    <span key={at} className={isDiff ? LINES[line[0]!] : undefined}>
      {isDiff && line.startsWith('@@') ? line.slice(3) : colored?.lines[at] === line ? colored.tokens[at]!.map(([text, kind], index) => (kind ? <i key={index} className={`code-${kind}`}>{text}</i> : text)) : line}
      {!isDiff && at < lines.length - 1 && '\n'}
    </span>
  ))
}

const LINES: Record<string, string> = { '+': 'added', '-': 'removed', '@': 'gap' }

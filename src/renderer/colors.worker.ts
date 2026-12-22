import { colorCode, colorDiff } from './colors.ts'
import type { Answer, Question } from './Code.tsx'

// Here instead of in the window, so big grammars such as C++'s and long diffs can't hold it up.
addEventListener('message', async ({ data: { id, lines, language, isDiff } }: MessageEvent<Question>) => {
  const tokens = await (isDiff ? colorDiff : colorCode)(lines, language).catch((error: unknown) => {
    console.error(`Couldn't color some ${language}:`, error)
    return null
  })
  postMessage({ id, tokens } satisfies Answer)
})

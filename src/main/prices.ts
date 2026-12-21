import type { TokenSplit } from '../shared.ts'
import type { Request } from './logs.ts'
import prices from './prices.json' with { type: 'json' }

type Rates = Record<string, number>

/** What a request costs at API prices, and what its cache reads saved. Null if its model's prices aren't known. */
export function price({ model, tokens, hourLong, fast }: Pick<Request, 'model' | 'tokens' | 'hourLong' | 'fast'>): { cost: TokenSplit; saved: number } | null {
  const rates = (prices as Record<string, Rates | undefined>)[model]
  if (!rates) return null
  const tier = findTier(rates, tokens.input + tokens.cacheRead + tokens.cacheWrite)
  const multiplier = fast ? (rates['fast'] ?? 1) : 1
  const rate = (name: string): number | undefined => {
    const priority = fast ? (rates[`${name}${tier}_priority`] ?? rates[`${name}_priority`]) : undefined
    const found = priority ?? rates[`${name}${tier}`] ?? rates[name]
    return found === undefined ? undefined : found * multiplier
  }
  const input = rate('input_cost_per_token')
  const output = rate('output_cost_per_token')
  if (input === undefined || output === undefined) return null
  const cacheRead = rate('cache_read_input_token_cost') ?? input
  const cacheWrite = rate('cache_creation_input_token_cost') ?? input
  // Writes cost more the longer they're kept.
  const hourLongWrite = rate('cache_creation_input_token_cost_above_1hr') ?? cacheWrite
  const long = Math.min(hourLong, tokens.cacheWrite)
  return {
    cost: {
      input: tokens.input * input,
      cacheRead: tokens.cacheRead * cacheRead,
      cacheWrite: (tokens.cacheWrite - long) * cacheWrite + long * hourLongWrite,
      output: tokens.output * output,
    },
    saved: tokens.cacheRead * (input - cacheRead),
  }
}

/** Some models cost more per token when a request is long. */
function findTier(rates: Rates, prompt: number): string {
  const limits = Object.keys(rates).flatMap((name) => /^input_cost_per_token_above_(\d+)k_tokens$/.exec(name)?.[1] ?? [])
  const passed = limits.map(Number).filter((limit) => prompt > limit * 1000)
  return passed.length > 0 ? `_above_${Math.max(...passed)}k_tokens` : ''
}

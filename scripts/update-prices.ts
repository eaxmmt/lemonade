// Refreshes src/main/prices.json, which usage costs are estimated from. Run it by hand when models or prices change.
import { writeFileSync } from 'node:fs'
import path from 'node:path'

const SOURCE = 'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json'
const RATE =
  /^(input_cost_per_token|output_cost_per_token|cache_read_input_token_cost|cache_creation_input_token_cost(_above_1hr)?)(_above_\d+k_tokens)?(_priority)?$/

const response = await fetch(SOURCE)
if (!response.ok) throw new Error(`Couldn't download the prices: ${response.status}`)
const source = (await response.json()) as Record<string, Record<string, unknown> & { provider_specific_entry?: { fast?: number } }>

const prices: Record<string, Record<string, number>> = {}
for (const [name, entry] of Object.entries(source)) {
  if (!['anthropic', 'openai', 'gemini'].includes(String(entry['litellm_provider']))) continue
  if (!['chat', 'responses'].includes(String(entry['mode'])) || name.startsWith('ft:')) continue
  const rates: Record<string, number> = {}
  for (const [key, value] of Object.entries(entry)) if (RATE.test(key) && typeof value === 'number') rates[key] = value
  if (entry.provider_specific_entry?.fast) rates['fast'] = entry.provider_specific_entry.fast
  if (rates['input_cost_per_token'] && rates['output_cost_per_token']) prices[name.split('/').pop()!] ??= rates
}

const models = Object.keys(prices).sort()
const lines = models.map((model) => `${JSON.stringify(model)}:${JSON.stringify(prices[model])}`)
writeFileSync(path.join(import.meta.dirname, '../src/main/prices.json'), `{\n${lines.join(',\n')}\n}\n`)
console.log(`${models.length} models`)

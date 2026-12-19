import type { Instruction } from '../instructions'

// The optional development proxy has no equivalent on the public solver.
export function bedrockEnabled() {
  return import.meta.env.DEV && import.meta.env.VITE_BEDROCK_RULES === 'true'
}

export async function suggestRules(lines: Instruction[], revision: number, signal: AbortSignal): Promise<unknown> {
  try {
    if (!bedrockEnabled()) throw new Error()
    const response = await fetch('/api/suggest-rules', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
      body: JSON.stringify({ input_revision: revision, lines: lines.map(line => line.text) }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    })
    if (!response.ok) throw new Error()
    const data = await response.json()
    if (data?.input_revision !== revision || !Array.isArray(data.intents)
        || Object.keys(data).some(k => !['input_revision', 'intents', 'request_id'].includes(k))) throw new Error()
    return data.intents
  } catch {
    throw new Error('Bedrock could not verify these instructions. Try the example phrases in this browser or use Add rule.')
  }
}

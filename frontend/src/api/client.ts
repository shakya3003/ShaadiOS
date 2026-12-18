import { validPlan, type RequestData, type Result } from '../domain'

const base = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '')

export async function checkHealth(signal: AbortSignal): Promise<boolean> {
  const response = await fetch(base + '/health', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(32000)]),
  })
  return response.ok && (await response.json()).status === 'ok'
}

export class PlanError extends Error {
  constructor(message: string, readonly requestId?: string) { super(message) }
}

export async function optimize(data: RequestData, signal: AbortSignal): Promise<Result> {
  const started = performance.now()
  const body = JSON.stringify(data)
  if (new TextEncoder().encode(body).length > 512 * 1024) {
    throw new PlanError('The event exceeds 512 KiB. Shorten labels or reduce the guest list.')
  }
  try {
    const response = await fetch(base + '/optimize', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
      signal: AbortSignal.any([signal, AbortSignal.timeout(32000)]),
    })
    if (response.status === 429) throw new PlanError('Too many requests. Wait a few seconds before trying again.')
    if (response.status === 422) {
      const issue = await response.json()
      throw new PlanError((issue.field || 'Input') + ' · ' + (issue.error || 'Check the event details.'), issue.request_id)
    }
    if (!response.ok) throw new PlanError('The service could not verify a plan. Try again shortly.')
    const result = await response.json()
    const elapsed = Math.round(performance.now() - started)
    if (result.input_revision !== data.input_revision) throw new PlanError('The event changed. Generate a new plan.')
    if (result.status === 'INFEASIBLE') {
      throw new PlanError('INFEASIBLE · ' + (result.message || 'Review the venue and required rules.'), result.request_id)
    }
    if (result.status === 'UNKNOWN') {
      throw new PlanError('UNKNOWN · Time ran out before a plan was found. Retry or simplify the rules.', result.request_id)
    }
    if (!validPlan(data, result)) throw new PlanError('The plan failed verification. Try again or check the event.')
    return { plan: result, elapsed }
  } catch (error) {
    if (error instanceof PlanError || signal.aborted) throw error
    if (error instanceof Error && error.name === 'TimeoutError') throw new PlanError('The request timed out. Try again.')
    throw new PlanError('The seating service is unavailable. Check the connection and try again.')
  }
}

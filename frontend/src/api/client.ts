const base = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '')

export async function checkHealth(signal: AbortSignal): Promise<boolean> {
  const response = await fetch(`${base}/health`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  })
  return response.ok && (await response.json()).status === 'ok'
}

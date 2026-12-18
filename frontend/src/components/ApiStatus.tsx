import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { checkHealth } from '../api/client'

export function ApiStatus() {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<'Checking API' | 'API connected' | 'API offline'>('Checking API')

  useEffect(() => {
    const controller = new AbortController()
    setState('Checking API')
    checkHealth(controller.signal).catch(() => false).then(online => {
      if (!controller.signal.aborted) setState(online ? 'API connected' : 'API offline')
    })
    return () => controller.abort()
  }, [attempt])

  return (
    <button type="button" className="flex items-center gap-2 text-sm text-stone-600 hover:text-stone-950"
      onClick={() => setAttempt(attempt + 1)} disabled={state === 'Checking API'}
      title="Check the API connection" aria-label={`${state}. Check connection`}>
      <span className={`size-2 rounded-full ${state === 'API connected' ? 'bg-emerald-600' : 'bg-amber-500'}`} />
      <span aria-live="polite">{state}</span>
      <RefreshCw size={14} aria-hidden />
    </button>
  )
}

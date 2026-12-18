import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { encode, openWorkspace, storageKey } from './storage'
import { reduce } from './workspace'

export function useStoredWorkspace() {
  const [start] = useState(openWorkspace)
  const [state, dispatch] = useReducer(reduce, start.workspace)
  const [warning, setWarning] = useState(start.warning)
  const { index, event, edited, approved } = state
  const content = useMemo(() => encode({ index, event, edited, approved }), [index, event, edited, approved])
  const previous = useRef(content)
  const saved = useRef(start.raw)

  useEffect(() => {
    if (content === previous.current) return
    previous.current = content
    try {
      if (saved.current !== localStorage.getItem(storageKey)) {
        setWarning('Another tab changed the saved event. This tab will keep its changes in memory. Reload to use the latest save.')
        return
      }
      if (content === null) localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey, content)
      saved.current = content
      setWarning(undefined)
    } catch {
      setWarning('Could not save changes in this browser. Export the approved plan before leaving the page.')
    }
  }, [content])

  function reset() {
    try {
      localStorage.removeItem(storageKey)
      saved.current = null
      previous.current = null
      setWarning(undefined)
      dispatch({ type: 'load', index: 0 })
      return true
    } catch {
      setWarning('Could not clear browser storage. The current event is still open.')
      return false
    }
  }

  return { state, dispatch, warning, reset }
}

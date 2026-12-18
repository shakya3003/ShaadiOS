import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export default function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const id = useId()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog className="modal" ref={ref} aria-labelledby={id} onCancel={close}>
    <div className="row spread mb-5"><h2 id={id}>{title}</h2>
      <button type="button" className="icon" aria-label="Close dialog" onClick={close}><X /></button>
    </div>
    {children}
  </dialog>
}

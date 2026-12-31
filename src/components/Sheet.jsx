import { useEffect, useRef } from 'react'

/** A panel that slides up. Closes with the button, Escape or a press outside it. */
export default function Sheet({ title, onClose, header, children }) {
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog ref={dialog} aria-label={title} className="sheet" onCancel={(event) => { event.preventDefault(); onClose() }} onClick={(event) => event.target === dialog.current && onClose()}>
      <div className="border-b border-line px-5 pb-4 pt-3 sm:px-8">
        <div className="flex items-center justify-between">
          <p className="font-display text-lg font-semibold">{title}</p>
          <button type="button" className="link -mr-2 font-semibold" onClick={onClose}>Close</button>
        </div>
        {header}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-8">{children}</div>
    </dialog>
  )
}

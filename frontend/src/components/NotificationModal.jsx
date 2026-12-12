import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

const VARIANTS = {
  success: {
    ring: 'bg-emerald-50 ring-emerald-100',
    icon: 'bg-gradient-to-br from-[#0F5132] to-[#198754] text-white shadow-[0_8px_20px_-6px_rgba(15,81,50,0.55)]',
    button: 'bg-[#0F5132] hover:bg-[#146c43] focus-visible:ring-emerald-300',
    bar: 'bg-[#0F5132]',
    accent: 'bg-[#0F5132]',
    path: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  },
  error: {
    ring: 'bg-rose-50 ring-rose-100',
    icon: 'bg-gradient-to-br from-rose-600 to-red-500 text-white shadow-[0_8px_20px_-6px_rgba(225,29,72,0.55)]',
    button: 'bg-rose-600 hover:bg-rose-700 focus-visible:ring-rose-300',
    bar: 'bg-rose-600',
    accent: 'bg-rose-600',
    path: <path d="M7 7l10 10M17 7L7 17" />,
  },
  warning: {
    ring: 'bg-amber-50 ring-amber-100',
    icon: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-[0_8px_20px_-6px_rgba(217,119,6,0.55)]',
    button: 'bg-amber-600 hover:bg-amber-700 focus-visible:ring-amber-300',
    bar: 'bg-amber-500',
    accent: 'bg-amber-500',
    path: <path d="M12 7.5v6M12 17h.01" />,
  },
  info: {
    ring: 'bg-sky-50 ring-sky-100',
    icon: 'bg-gradient-to-br from-sky-600 to-cyan-500 text-white shadow-[0_8px_20px_-6px_rgba(2,132,199,0.55)]',
    button: 'bg-sky-600 hover:bg-sky-700 focus-visible:ring-sky-300',
    bar: 'bg-sky-600',
    accent: 'bg-sky-600',
    path: <path d="M12 11v6M12 7.5h.01" />,
  },
}

/**
 * Pop-up notifikasi & konfirmasi terpusat (centered modal overlay).
 * notification: { type, title, message, confirmText, cancelText, isConfirm, autoClose (ms, opsional) }
 */
export default function NotificationModal({ notification, onClose, onConfirm }) {
  const {
    type = 'info',
    title,
    message,
    confirmText = 'OK',
    cancelText = 'Batal',
    isConfirm = false,
    autoClose,
  } = notification
  const variant = VARIANTS[type] || VARIANTS.info
  const buttonRef = useRef(null)

  useEffect(() => {
    buttonRef.current?.focus()
    function handleKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (!isConfirm && event.key === 'Enter') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [isConfirm, onClose])

  useEffect(() => {
    if (!autoClose || isConfirm) return undefined
    const timer = setTimeout(onClose, autoClose)
    return () => clearTimeout(timer)
  }, [autoClose, isConfirm, onClose])

  return createPortal(
    <div
      className="notif-overlay fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[3px]"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <div
        role={type === 'error' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby="notif-title"
        aria-describedby="notif-message"
        className="notif-card relative w-full max-w-[360px] overflow-hidden rounded-[22px] bg-white px-6 pb-6 pt-8 text-center shadow-[0_24px_60px_-12px_rgba(15,23,42,0.35)]"
      >
        <span className={`absolute inset-x-0 top-0 h-1 ${variant.accent}`} aria-hidden="true" />

        <div className={`notif-icon mx-auto mb-4 flex h-[74px] w-[74px] items-center justify-center rounded-full ring-8 ${variant.ring}`}>
          <div className={`flex h-14 w-14 items-center justify-center rounded-full ${variant.icon}`}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {variant.path}
            </svg>
          </div>
        </div>

        <h3 id="notif-title" className="m-0 text-[17px] font-bold tracking-tight text-slate-900">{title}</h3>
        {message && (
          <p id="notif-message" className="mx-auto mt-2 max-w-[290px] whitespace-pre-line break-words text-[13px] leading-relaxed text-slate-500">
            {message}
          </p>
        )}

        {isConfirm ? (
          <div className="mt-6 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 w-full items-center justify-center rounded-xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-slate-200 cursor-pointer"
            >
              {cancelText}
            </button>
            <button
              ref={buttonRef}
              type="button"
              onClick={onConfirm}
              className={`inline-flex h-10 w-full items-center justify-center rounded-xl text-[13px] font-semibold text-white transition-colors focus:outline-none focus-visible:ring-4 cursor-pointer ${variant.button}`}
            >
              {confirmText}
            </button>
          </div>
        ) : (
          <button
            ref={buttonRef}
            type="button"
            onClick={onClose}
            className={`mt-6 inline-flex h-10 w-full items-center justify-center rounded-xl text-[13px] font-semibold text-white transition-colors focus:outline-none focus-visible:ring-4 ${variant.button}`}
          >
            {confirmText}
          </button>
        )}

        {autoClose && !isConfirm ? (
          <span className="absolute inset-x-0 bottom-0 h-[3px] bg-slate-100" aria-hidden="true">
            <span className={`notif-progress block h-full ${variant.bar}`} style={{ animationDuration: `${autoClose}ms` }} />
          </span>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

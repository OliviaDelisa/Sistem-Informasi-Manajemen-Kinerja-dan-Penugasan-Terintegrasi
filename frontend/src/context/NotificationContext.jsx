/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import NotificationModal from '../components/NotificationModal.jsx'

const NotificationContext = createContext(null)

// Jembatan global agar kode non-komponen (helper/service) juga bisa memicu pop-up.
let externalNotify = null
export function notify(options) {
  if (externalNotify) externalNotify(options)
}

export function NotificationProvider({ children }) {
  const [queue, setQueue] = useState([])
  const idRef = useRef(0)

  const show = useCallback((options) => {
    const payload = typeof options === 'string' ? { message: options } : options || {}
    idRef.current += 1
    const id = idRef.current
    setQueue((current) => [...current, { id, type: 'info', ...payload }])
    return id
  }, [])

  const close = useCallback((id) => {
    setQueue((current) => {
      const target = current.find((item) => item.id === id)
      if (target?.onClose) setTimeout(target.onClose, 0)
      return current.filter((item) => item.id !== id)
    })
  }, [])

  const api = useMemo(() => {
    const build = (type, defaultTitle) => (message, options = {}) =>
      show({ type, title: options.title || defaultTitle, message, ...options })
    return {
      show,
      close,
      showSuccess: build('success', 'Berhasil'),
      showError: build('error', 'Gagal'),
      showWarning: build('warning', 'Perhatian'),
      showInfo: build('info', 'Informasi'),
    }
  }, [show, close])

  useEffect(() => {
    externalNotify = show
    return () => {
      if (externalNotify === show) externalNotify = null
    }
  }, [show])

  const active = queue[0] || null
  const activeId = active?.id
  const handleClose = useCallback(() => {
    if (activeId != null) close(activeId)
  }, [activeId, close])

  return (
    <NotificationContext.Provider value={api}>
      {children}
      {active && (
        <NotificationModal
          key={active.id}
          notification={active}
          onClose={handleClose}
        />
      )}
    </NotificationContext.Provider>
  )
}

export function useNotification() {
  const context = useContext(NotificationContext)
  if (!context) {
    throw new Error('useNotification harus dipakai di dalam <NotificationProvider>.')
  }
  return context
}

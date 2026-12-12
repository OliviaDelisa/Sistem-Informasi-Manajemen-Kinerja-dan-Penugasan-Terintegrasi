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
  const pendingResolversRef = useRef(new Map())

  const show = useCallback((options) => {
    const payload = typeof options === 'string' ? { message: options } : options || {}
    idRef.current += 1
    const id = idRef.current
    setQueue((current) => [...current, { id, type: 'info', ...payload }])
    return id
  }, [])

  const resolveAndClose = useCallback((id, confirmed = false) => {
    const resolver = pendingResolversRef.current.get(id)
    if (resolver) {
      pendingResolversRef.current.delete(id)
      resolver(confirmed)
    }
    setQueue((current) => {
      const target = current.find((item) => item.id === id)
      if (!resolver && target?.onClose) setTimeout(target.onClose, 0)
      return current.filter((item) => item.id !== id)
    })
  }, [])

  const close = useCallback((id) => {
    resolveAndClose(id, false)
  }, [resolveAndClose])

  const showConfirm = useCallback((message, options = {}) => {
    return new Promise((resolve) => {
      idRef.current += 1
      const id = idRef.current
      pendingResolversRef.current.set(id, resolve)
      setQueue((current) => [
        ...current,
        {
          id,
          type: options.type || 'warning',
          title: options.title || 'Konfirmasi',
          message,
          confirmText: options.confirmText || 'Lanjutkan',
          cancelText: options.cancelText || 'Batal',
          isConfirm: true,
          ...options,
        },
      ])
    })
  }, [])

  const api = useMemo(() => {
    const build = (type, defaultTitle) => (message, options = {}) =>
      show({ type, title: options.title || defaultTitle, message, ...options })
    return {
      show,
      close,
      showConfirm,
      showSuccess: build('success', 'Berhasil'),
      showError: build('error', 'Gagal'),
      showWarning: build('warning', 'Perhatian'),
      showInfo: build('info', 'Informasi'),
    }
  }, [show, close, showConfirm])

  useEffect(() => {
    externalNotify = show
    return () => {
      if (externalNotify === show) externalNotify = null
    }
  }, [show])

  const active = queue[0] || null
  const activeId = active?.id
  const handleClose = useCallback(() => {
    if (activeId != null) resolveAndClose(activeId, false)
  }, [activeId, resolveAndClose])
  const handleConfirm = useCallback(() => {
    if (activeId != null) resolveAndClose(activeId, true)
  }, [activeId, resolveAndClose])

  return (
    <NotificationContext.Provider value={api}>
      {children}
      {active && (
        <NotificationModal
          key={active.id}
          notification={active}
          onClose={handleClose}
          onConfirm={handleConfirm}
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

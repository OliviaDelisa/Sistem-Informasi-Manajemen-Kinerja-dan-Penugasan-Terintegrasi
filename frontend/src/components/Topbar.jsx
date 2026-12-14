import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import {
  fetchNotifikasi,
  markAllNotifikasiReadApi,
  markNotifikasiReadApi,
} from '../services/penugasanApi'

function formatNotifTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export default function Topbar({
  role,
  userId = null,
  onOpenMenu,
  activeMenu,
  onLogout,
  onSelectNotification = null,
}) {
  const pageTitle = activeMenu || role.title
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [openDropdown, setOpenDropdown] = useState(false)
  const notifContainerRef = useRef(null)

  const loadNotifications = useCallback(async () => {
    if (!userId) return
    try {
      const res = await fetchNotifikasi(userId)
      setNotifications(res.data || [])
      setUnreadCount(Number(res.unreadCount || 0))
    } catch (err) {
      console.error(err)
    }
  }, [userId])

  useEffect(() => {
    loadNotifications()
  }, [loadNotifications, activeMenu])

  useEffect(() => {
    if (!userId) return undefined
    const handleEvent = () => loadNotifications()
    window.addEventListener('simkp:notifikasi-updated', handleEvent)
    const intervalId = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        loadNotifications()
      }
    }, 30000)
    return () => {
      window.removeEventListener('simkp:notifikasi-updated', handleEvent)
      window.clearInterval(intervalId)
    }
  }, [userId, loadNotifications])

  useEffect(() => {
    if (!openDropdown) return undefined
    const handleOutside = (event) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(event.target)) {
        setOpenDropdown(false)
      }
    }
    const handleEsc = (event) => {
      if (event.key === 'Escape') setOpenDropdown(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [openDropdown])

  async function handleNotificationClick(notif) {
    try {
      if (!notif.sudah_dibaca) {
        await markNotifikasiReadApi(notif.id_notifikasi, userId)
        await loadNotifications()
      }
    } catch (err) {
      console.error(err)
    }
    setOpenDropdown(false)
    onSelectNotification?.(notif)
  }

  async function handleMarkAllRead() {
    if (!userId) return
    try {
      await markAllNotifikasiReadApi(userId)
      await loadNotifications()
    } catch (err) {
      console.error(err)
    }
  }

  return (
    <header className="h-14 px-2.5 sm:px-5 md:px-7 flex items-center justify-between gap-2 bg-white/85 backdrop-blur-xl sticky top-0 z-20 border-b border-slate-200/70">
      <div className="flex items-center gap-2 min-w-0">
        {onOpenMenu && (
          <button
            type="button"
            className="md:hidden grid place-items-center size-11 shrink-0 rounded-lg text-slate-600 hover:bg-slate-100"
            onClick={onOpenMenu}
            aria-label="Buka menu"
            aria-haspopup="dialog"
            aria-controls="mobile-navigation"
          >
            <Icon name="menu" size={16} />
          </button>
        )}
        <div className="flex items-center gap-2 text-xs min-w-0">
          <span className="text-slate-400 font-semibold hidden sm:inline">SIM-KP</span>
          <span className="text-slate-300 hidden sm:inline">/</span>
          <strong className="text-slate-900 font-bold leading-tight md:truncate">{pageTitle}</strong>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        {userId && (
          <div className="sm:relative" ref={notifContainerRef}>
            <button
              type="button"
              onClick={() => {
                const next = !openDropdown
                setOpenDropdown(next)
                if (next) loadNotifications()
              }}
              title="Notifikasi Sistem"
              aria-label="Buka notifikasi"
              aria-expanded={openDropdown}
              className="relative size-11 md:size-8 rounded-full flex items-center justify-center text-slate-600 bg-slate-100 hover:bg-slate-200/70 transition-colors cursor-pointer"
            >
              <Icon name="bell" size={16} />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center border border-white">
                  {unreadCount}
                </span>
              )}
            </button>

            {openDropdown && (
              <div className="absolute max-sm:inset-x-2.5 max-sm:top-full mt-2 sm:right-0 sm:w-96 sm:max-w-[90vw] bg-white rounded-2xl shadow-2xl border border-slate-200 z-50 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Notifikasi Sistem</h4>
                    <span className="text-[10px] text-slate-500">
                      {unreadCount > 0 ? `${unreadCount} notifikasi belum dibaca` : 'Semua notifikasi sudah dibaca'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-[11px] font-bold text-[#0F5132] hover:underline cursor-pointer"
                      >
                        Tandai semua dibaca
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setOpenDropdown(false)}
                      aria-label="Tutup notifikasi"
                      className="text-xs text-slate-400 hover:text-slate-700 px-1 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                <div className="max-h-96 max-md:max-h-[min(60dvh,24rem)] overflow-y-auto divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      Belum ada notifikasi masuk.
                    </div>
                  ) : (
                    notifications.map((n) => {
                      const isResetRequest = n.jenis === 'REQUEST_RESET_PASSWORD'
                      return (
                        <button
                          key={n.id_notifikasi}
                          type="button"
                          onClick={() => handleNotificationClick(n)}
                          className={`w-full p-3.5 text-left transition-colors cursor-pointer block ${
                            !n.sudah_dibaca
                              ? isResetRequest
                                ? 'bg-amber-50/75 hover:bg-amber-50'
                                : 'bg-emerald-50/60 hover:bg-emerald-50'
                              : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isResetRequest
                                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                  : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              }`}
                            >
                              {isResetRequest ? 'Reset Password' : 'Informasi'}
                            </span>
                            <span className="text-[10px] text-slate-400">{formatNotifTime(n.waktu)}</span>
                          </div>
                          <p className="text-xs font-bold text-slate-900">{n.judul}</p>
                          <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">{n.pesan}</p>
                          {isResetRequest && (
                            <span className="inline-block mt-1.5 text-[10px] font-semibold text-[#0F5132]">
                              Klik untuk buka Manajemen Akun →
                            </span>
                          )}
                        </button>
                      )
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center gap-2.5 rounded-full bg-slate-50/90 border border-slate-200/75 p-1 sm:pl-1.5 sm:pr-3">
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#115e36] to-[#072a16] text-white text-[10.5px] font-bold flex items-center justify-center shrink-0">
            {role.initials || 'SA'}
          </div>
          <div className="hidden sm:flex flex-col leading-none">
            <strong className="text-[11.5px] font-bold text-slate-900">{role.name || role.label}</strong>
            <span className="text-[10px] font-medium text-slate-500 mt-0.5">{role.position || role.department}</span>
          </div>
        </div>
        {onLogout && (
          <button
            type="button"
            onClick={onLogout}
            title="Keluar"
            className="grid place-items-center size-11 md:size-auto md:p-2 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
          >
            <Icon name="logout" size={15} />
          </button>
        )}
      </div>
    </header>
  )
}

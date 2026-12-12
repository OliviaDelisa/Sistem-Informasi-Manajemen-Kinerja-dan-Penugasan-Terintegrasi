import { useState, useEffect, useCallback, useRef } from 'react';
import ProfilePasswordModal from './ProfilePasswordModal';
import Icon from './Icon';
import {
  fetchNotifikasi,
  markNotifikasiReadApi,
  markAllNotifikasiReadApi,
} from '../services/penugasanApi';

const MENU_TITLES = {
  dashboard: 'Dashboard Kinerja',
  penugasan: 'Manajemen Penugasan',
  'penugasan-masuk': 'Penugasan Masuk',
  riwayat: 'Riwayat Penugasan',
  logbook: 'Logbook Kegiatan',
  kepanitiaan: 'Kepanitiaan',
  'validasi-kepanitiaan': 'Validasi Logbook Kepanitiaan',
  rekap: 'Rekap Kinerja',
  'catatan-disiplin': 'Catatan Disiplin Pegawai',
};

export default function PenugasanHeader({
  user = null,
  userId = null,
  activeMenu = 'penugasan',
  userName = 'Dr. Eng. Lusi Susanti, S.T., M.Eng',
  userRole = 'Pegawai',
  userEmail = '',
  onOpenRiwayatDetail = null,
  onLogout = () => {},
  onOpenMenu,
}) {
  const effectiveUserId = userId || user?.id || null;
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const dropdownRef = useRef(null);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [openDropdown, setOpenDropdown] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!effectiveUserId) return;
    try {
      const res = await fetchNotifikasi(effectiveUserId);
      setNotifications(res.data || []);
      setUnreadCount(Number(res.unreadCount || 0));
    } catch (err) {
      console.error(err);
    }
  }, [effectiveUserId]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications, activeMenu]);

  useEffect(() => {
    const handler = () => loadNotifications();
    window.addEventListener('simkp:notifikasi-updated', handler);
    return () => window.removeEventListener('simkp:notifikasi-updated', handler);
  }, [loadNotifications]);

  const handleMarkRead = async (notif) => {
    try {
      if (!notif.sudah_dibaca) {
        await markNotifikasiReadApi(notif.id_notifikasi, user?.id);
        await loadNotifications();
      }
      if (notif.id_penugasan && onOpenRiwayatDetail) {
        setOpenDropdown(false);
        onOpenRiwayatDetail(notif.id_penugasan);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkAllRead = async () => {
    if (!effectiveUserId) return;
    try {
      await markAllNotifikasiReadApi(effectiveUserId);
      await loadNotifications();
    } catch (err) {
      console.error(err);
    }
  };

  const initials =
    (userName || 'U')
      .split(' ')
      .filter((w) => !w.includes('.'))
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'FT';

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handleOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  return (
    <>
      <header className="max-md:min-h-14 md:h-14 px-2.5 sm:px-5 md:px-7 flex justify-between items-center max-md:gap-2 bg-white/85 backdrop-blur-xl sticky top-0 z-20 border-b border-slate-200/70">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-xs min-w-0">
          {onOpenMenu && (
            <button
              type="button"
              aria-label="Buka menu"
              aria-haspopup="dialog"
              aria-controls="mobile-navigation"
              onClick={onOpenMenu}
              className="md:hidden grid size-11 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Icon name="menu" size={18} />
            </button>
          )}
          <span className="text-slate-400 font-semibold hidden sm:inline">SIM-KP</span>
          <span className="text-slate-300 hidden sm:inline">/</span>
          <span className="text-slate-900 font-bold max-md:leading-tight md:truncate">
            {MENU_TITLES[activeMenu] || 'Manajemen Kinerja'}
          </span>
        </div>

        {/* Notification Bell + Interactive User Profile Pill & Logout */}
        <div className="flex max-md:shrink-0 items-center gap-1 sm:gap-2.5">
          <div className="sm:relative">
            <button
              type="button"
              onClick={() => {
                const next = !openDropdown;
                setOpenDropdown(next);
                if (next) loadNotifications();
              }}
              title="Pemberitahuan Penugasan & Penolakan"
              aria-expanded={openDropdown}
              className="relative size-11 md:size-8 rounded-full flex items-center justify-center text-slate-600 bg-slate-100 hover:bg-slate-200/70 transition-colors cursor-pointer"
            >
              <span className="text-xs">🔔</span>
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
                    <h4 className="text-xs font-bold text-slate-900">Notifikasi Penugasan &amp; Delegasi</h4>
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
                      className="text-xs text-slate-400 hover:text-slate-700 px-1 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                <div className="max-h-96 max-md:max-h-[min(60dvh,24rem)] overflow-y-auto max-md:overscroll-contain divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      Belum ada notifikasi penugasan atau delegasi.
                    </div>
                  ) : (
                    notifications.map((n) => {
                      const isReject = n.jenis === 'PENOLAKAN_TUGAS';
                      const isDeadline = n.jenis === 'deadline_reminder';
                      const isBypass = n.jenis === 'BYPASS_TEMBUSAN' || n.jenis === 'TUGAS_BYPASS';
                      const isTransfer = n.jenis === 'TUGAS_DIALIHKAN_MASUK' || n.jenis === 'TUGAS_DIALIHKAN_KELUAR';
                      return (
                        <div
                          key={n.id_notifikasi}
                          onClick={() => handleMarkRead(n)}
                          className={`p-3.5 text-left transition-colors cursor-pointer ${
                            !n.sudah_dibaca
                              ? isReject
                                ? 'bg-rose-50/70 hover:bg-rose-50'
                                : isDeadline
                                ? 'bg-orange-50/80 hover:bg-orange-50'
                                : isBypass
                                ? 'bg-amber-50/80 hover:bg-amber-50'
                                : 'bg-emerald-50/60 hover:bg-emerald-50'
                              : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                                isReject
                                  ? 'bg-rose-100 text-rose-800'
                                  : isDeadline
                                  ? 'bg-orange-100 text-orange-800 border border-orange-200'
                                  : isBypass
                                  ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                  : isTransfer
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : n.jenis === 'TUGAS_SELESAI'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-sky-100 text-sky-800'
                              }`}
                            >
                              {isReject
                                ? '⚠️ PENOLAKAN TUGAS (1-LEVEL UP)'
                                : isDeadline
                                ? '⏰ MENDEKATI TENGGAT (H-1)'
                                : isBypass
                                ? '⚡ BYPASS / ESKALASI'
                                : isTransfer
                                ? '⇄ ALIH TUGAS PELAKSANA'
                                : n.jenis === 'TUGAS_SELESAI'
                                ? '✓ TUGAS SELESAI'
                                : n.jenis === 'PROGRES_DIPERBARUI'
                                ? '↑ PROGRES DIPERBARUI'
                                : '📋 PENUGASAN MASUK'}
                            </span>
                            {!n.sudah_dibaca && (
                              <span className="w-2 h-2 rounded-full bg-rose-600 shrink-0 mt-1" />
                            )}
                          </div>
                          <div className="text-xs font-bold text-slate-900 mt-1">{n.judul}</div>
                          <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">{n.pesan}</div>
                          {n.alasan_penolakan && (
                            <div className="mt-1.5 p-2 rounded-lg bg-rose-100/70 border border-rose-200 text-[11px] text-rose-800">
                              <strong>Alasan Penolakan:</strong> {n.alasan_penolakan}
                            </div>
                          )}
                          <div className="text-[10px] text-slate-400 mt-1.5 flex items-center justify-between">
                            <span>
                              {n.nama_pengirim ? `${n.nama_pengirim} (${n.jabatan_pengirim || ''})` : 'Sistem'}
                            </span>
                            <span>{n.waktu ? String(n.waktu).replace('T', ' ').slice(0, 16) : ''}</span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              title="Profil & Ganti Password"
              className="flex max-md:min-h-11 items-center gap-1.5 md:gap-2.5 rounded-full bg-slate-50/90 hover:bg-emerald-50/70 border border-slate-200/75 hover:border-emerald-300/80 py-1 pl-1.5 pr-2 md:pr-3 transition-colors cursor-pointer"
            >
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#115e36] to-[#072a16] text-white text-[10.5px] font-bold flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="hidden md:flex items-center gap-2 leading-none">
                <span className="text-slate-900 text-[11.5px] font-bold">{userName}</span>
                <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/70 text-[#0B4627]">
                  {userRole}
                </span>
              </div>
              <svg
                className={`w-3.5 h-3.5 text-slate-400 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-64 max-md:max-w-[calc(100vw-1.25rem)] rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-xl z-40"
              >
                <div className="px-3 py-2.5 border-b border-slate-100">
                  <div className="text-xs font-bold text-slate-900 truncate">{userName}</div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">{user?.username || userEmail || '—'}</div>
                  <div className="text-[10.5px] font-semibold text-[#0F5132] truncate mt-1">
                    {user?.position || userRole} · {user?.unit || 'FTI UNAND'}
                  </div>
                </div>

                <div className="pt-1 flex flex-col gap-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setProfileOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:text-[#0F5132] transition-colors cursor-pointer"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                    <span>Profil &amp; Ganti Password</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                      <polyline points="16 17 21 12 16 7" />
                      <line x1="21" y1="12" x2="9" y2="12" />
                    </svg>
                    <span>Keluar</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={onLogout}
            title="Keluar"
            className="max-md:hidden p-2 rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
          >
            <svg className="w-[15px] h-[15px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
          </button>
        </div>
      </header>

      {profileOpen && (
        <ProfilePasswordModal
          user={user}
          userName={userName}
          userRole={userRole}
          userEmail={userEmail}
          onClose={() => setProfileOpen(false)}
        />
      )}
    </>
  );
}

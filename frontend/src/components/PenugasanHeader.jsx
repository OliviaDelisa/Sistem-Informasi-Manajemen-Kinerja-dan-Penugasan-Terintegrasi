import React, { useState, useEffect, useCallback } from 'react';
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
  spk: 'Rekomendasi SPK',
  disiplin: 'Catatan Disiplin',
  'catatan-disiplin': 'Catatan Disiplin Pegawai',
  laporan: 'Laporan Kinerja',
};

export default function PenugasanHeader({
  userId = null,
  activeMenu = 'penugasan',
  userName = 'Dr. Eng. Lusi Susanti, S.T., M.Eng',
  userRole = 'Pegawai',
  onOpenRiwayatDetail = null,
  onLogout = () => {},
}) {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [openDropdown, setOpenDropdown] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetchNotifikasi(userId);
      setNotifications(res.data || []);
      setUnreadCount(Number(res.unreadCount || 0));
    } catch (err) {
      console.error(err);
    }
  }, [userId]);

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
        await markNotifikasiReadApi(notif.id_notifikasi);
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
    if (!userId) return;
    try {
      await markAllNotifikasiReadApi(userId);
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

  return (
    <header className="h-14 px-5 md:px-7 flex justify-between items-center bg-white/85 backdrop-blur-xl sticky top-0 z-20 border-b border-slate-200/70">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-xs min-w-0">
        <span className="text-slate-400 font-semibold hidden sm:inline">SIM-KP</span>
        <span className="text-slate-300 hidden sm:inline">/</span>
        <span className="text-slate-900 font-bold truncate">
          {MENU_TITLES[activeMenu] || 'Manajemen Kinerja'}
        </span>
      </div>

      {/* Notification Bell, User Profile Pill & Logout */}
      <div className="flex items-center gap-2.5">
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              const next = !openDropdown;
              setOpenDropdown(next);
              if (next) loadNotifications();
            }}
            title="Pemberitahuan Penugasan & Penolakan"
            className="relative w-8 h-8 rounded-full flex items-center justify-center text-slate-600 bg-slate-100 hover:bg-slate-200/70 transition-colors cursor-pointer"
          >
            <span className="text-xs">🔔</span>
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center border border-white">
                {unreadCount}
              </span>
            )}
          </button>

          {openDropdown && (
            <div className="absolute right-0 mt-2 w-96 max-w-[90vw] bg-white rounded-2xl shadow-2xl border border-slate-200 z-50 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                <div>
                  <h4 className="text-xs font-bold text-slate-900">Notifikasi Penugasan & Delegasi</h4>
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

              <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                {notifications.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    Belum ada notifikasi penugasan atau delegasi.
                  </div>
                ) : (
                  notifications.map((n) => {
                    const isReject = n.jenis === 'PENOLAKAN_TUGAS';
                    return (
                      <div
                        key={n.id_notifikasi}
                        onClick={() => handleMarkRead(n)}
                        className={`p-3.5 text-left transition-colors cursor-pointer ${
                          !n.sudah_dibaca
                            ? isReject
                              ? 'bg-rose-50/70 hover:bg-rose-50'
                              : 'bg-emerald-50/60 hover:bg-emerald-50'
                            : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                              isReject
                                ? 'bg-rose-100 text-rose-800'
                                : n.jenis === 'TUGAS_SELESAI'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-sky-100 text-sky-800'
                            }`}
                          >
                            {isReject
                              ? '⚠️ PENOLAKAN TUGAS (1-LEVEL UP)'
                              : n.jenis === 'TUGAS_SELESAI'
                              ? '✓ TUGAS SELESAI'
                              : n.jenis === 'PROGRES_DIPERBARUI'
                              ? '↑ PROGRES DIPERBARUI'
                              : '📋 PENUGASAN / DELEGASI'}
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

        <div className="flex items-center gap-2.5 rounded-full bg-slate-50/90 border border-slate-200/75 py-1 pl-1.5 pr-3">
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#115e36] to-[#072a16] text-white text-[10.5px] font-bold flex items-center justify-center shrink-0">
            {initials}
          </div>
          <div className="hidden sm:flex items-center gap-2 leading-none">
            <span className="text-slate-900 text-[11.5px] font-bold">{userName}</span>
            <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/70 text-[#0B4627]">
              {userRole}
            </span>
          </div>
        </div>
        <button
          onClick={onLogout}
          title="Keluar"
          className="p-2 rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
        >
          <svg className="w-[15px] h-[15px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
        </button>
      </div>
    </header>
  );
}

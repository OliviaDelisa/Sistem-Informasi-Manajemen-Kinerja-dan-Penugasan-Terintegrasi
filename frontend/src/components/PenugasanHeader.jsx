import React from 'react';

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
  laporan: 'Laporan Kinerja',
};

export default function PenugasanHeader({
  activeMenu = 'penugasan',
  userName = 'Pengguna',
  userRole = 'Pegawai',
  onLogout = () => {},
}) {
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

      {/* User Profile Pill & Logout */}
      <div className="flex items-center gap-2">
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

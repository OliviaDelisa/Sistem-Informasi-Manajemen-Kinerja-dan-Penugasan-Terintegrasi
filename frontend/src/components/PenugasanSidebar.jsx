import React, { useState } from 'react';
import logoApp from '../assets/logoapp.png';

const MENU_BY_ROLE = {
  dekan: [
    { id: 'dashboard', label: 'Dashboard', icon: 'grid' },
    { id: 'penugasan', label: 'Manajemen Penugasan', icon: 'clipboard' },
    { id: 'riwayat', label: 'Riwayat Penugasan', icon: 'history' },
    { id: 'logbook', label: 'Validasi Logbook', icon: 'book' },
    { id: 'kepanitiaan', label: 'Kepanitiaan', icon: 'users' },
    { id: 'validasi-kepanitiaan', label: 'Logbook Kepanitiaan', icon: 'check-badge' },
    { id: 'rekap', label: 'Rekap Kinerja', icon: 'bar-chart' },
    { id: 'spk', label: 'Rekomendasi SPK', icon: 'search-user' },
    { id: 'catatan-disiplin', label: 'Catatan Disiplin', icon: 'alert' },
    { id: 'laporan', label: 'Laporan', icon: 'file-text' },
  ],
  kepalaKantor: [
    { id: 'dashboard', label: 'Dashboard', icon: 'grid' },
    { id: 'penugasan-masuk', label: 'Penugasan Masuk', icon: 'inbox' },
    { id: 'penugasan', label: 'Kelola Penugasan', icon: 'clipboard' },
    { id: 'riwayat', label: 'Riwayat Penugasan', icon: 'history' },
    { id: 'kepanitiaan', label: 'Kepanitiaan', icon: 'users' },
    { id: 'validasi-kepanitiaan', label: 'Logbook Kepanitiaan', icon: 'check-badge' },
    { id: 'logbook', label: 'Logbook Kegiatan', icon: 'book' },
    { id: 'rekap', label: 'Rekap Kinerja', icon: 'bar-chart' },
    { id: 'spk', label: 'Rekomendasi SPK', icon: 'search-user' },
    { id: 'disiplin', label: 'Catatan Disiplin', icon: 'alert' },
    { id: 'laporan', label: 'Laporan', icon: 'file-text' },
  ],
  kasi: [
    { id: 'dashboard', label: 'Dashboard', icon: 'grid' },
    { id: 'penugasan-masuk', label: 'Penugasan Masuk', icon: 'inbox' },
    { id: 'penugasan', label: 'Penugasan', icon: 'send' },
    { id: 'riwayat', label: 'Riwayat Penugasan', icon: 'history' },
    { id: 'kepanitiaan', label: 'Kepanitiaan', icon: 'users' },
    { id: 'validasi-kepanitiaan', label: 'Logbook Kepanitiaan', icon: 'check-badge' },
    { id: 'logbook', label: 'Logbook Kegiatan', icon: 'book' },
    { id: 'rekap', label: 'Rekap Kinerja', icon: 'bar-chart' },
    { id: 'spk', label: 'Rekomendasi SPK', icon: 'search-user' },
    { id: 'laporan', label: 'Laporan', icon: 'file-text' },
  ],
  tendik: [
    { id: 'dashboard', label: 'Dashboard', icon: 'grid' },
    { id: 'penugasan-masuk', label: 'Penugasan Masuk', icon: 'inbox' },
    { id: 'riwayat', label: 'Riwayat Penugasan', icon: 'history' },
    { id: 'kepanitiaan', label: 'Kepanitiaan', icon: 'users' },
    { id: 'validasi-kepanitiaan', label: 'Logbook Kepanitiaan', icon: 'check-badge' },
    { id: 'logbook', label: 'Logbook Kegiatan', icon: 'book' },
    { id: 'rekap', label: 'Rekap Kinerja', icon: 'bar-chart' },
    { id: 'laporan', label: 'Laporan', icon: 'file-text' },
  ],
  dosen: [
    { id: 'dashboard', label: 'Dashboard', icon: 'grid' },
    { id: 'kepanitiaan', label: 'Kepanitiaan', icon: 'users' },
    { id: 'validasi-kepanitiaan', label: 'Logbook Kepanitiaan', icon: 'check-badge' },
    { id: 'logbook', label: 'Logbook Kegiatan', icon: 'book' },
    { id: 'riwayat', label: 'Riwayat Penugasan', icon: 'history' },
    { id: 'laporan', label: 'Laporan', icon: 'file-text' },
  ],
};

function MenuIcon({ type }) {
  switch (type) {
    case 'grid':
      return (
        <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="7" height="7" rx="1.8" />
          <rect x="14" y="3" width="7" height="7" rx="1.8" />
          <rect x="14" y="14" width="7" height="7" rx="1.8" />
          <rect x="3" y="14" width="7" height="7" rx="1.8" />
        </svg>
      );
    case 'inbox':
      return (
        <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
          <path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        </svg>
      );
    case 'clipboard':
      return (
        <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
          <rect x="8" y="2" width="8" height="4" rx="1" />
          <path d="M9 12h6M9 16h4" />
        </svg>
      );
    case 'send':
      return (
        <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <line x1="22" y1="2" x2="11" y2="13" />
          <polygon points="22 2 15 22 11 13 2 9 22 2" />
        </svg>
      );
    case 'history':
      return (
        <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
          <path d="M12 7v5l3.5 2" />
        </svg>
      );
    case 'users':
      return (
        <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'book':
      return (
        <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          <path d="M8 7h8M8 11h5" />
        </svg>
      );
    case 'check-badge':
      return (
        <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case 'bar-chart':
      return (
        <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      );
    case 'search-user':
      return (
        <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="10" cy="8" r="4" />
          <path d="M2 20c0-3.3 2.7-6 6-6h4" />
          <circle cx="17.5" cy="17.5" r="2.5" />
          <path d="M19.5 19.5 22 22" />
        </svg>
      );
    case 'alert':
      return (
        <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    default:
      return (
        <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      );
  }
}

export default function PenugasanSidebar({
  roleKey = 'dekan',
  userPosition = 'Dekan',
  activeMenu = 'penugasan',
  SubordinateSummary = 0,
  kepanitiaanPending = 0,
  onSelectMenu = () => {},
  onLogout = () => {},
}) {
  const [collapsed, setCollapsed] = useState(false);
  const baseMenu = MENU_BY_ROLE[roleKey] || MENU_BY_ROLE.dekan;
  const isWakilDekan =
    roleKey === 'dekan' &&
    ['Wakil Dekan I', 'Wakil Dekan II'].includes(String(userPosition || '').trim());
  const menuList = isWakilDekan
    ? [
        baseMenu[0],
        { id: 'penugasan-masuk', label: 'Penugasan Masuk', icon: 'inbox' },
        ...baseMenu.slice(1),
      ]
    : baseMenu;
  const numericQueue = Math.max(0, Number(SubordinateSummary) || 0);

  return (
    <aside
      style={{
        background: 'linear-gradient(180deg, #0b3f22 0%, #08321b 55%, #052212 100%)',
      }}
      className={`${
        collapsed ? 'w-[68px]' : 'w-[232px]'
      } sticky top-0 h-screen overflow-y-auto border-r border-emerald-950/50 flex flex-col justify-between shrink-0 transition-all duration-200 select-none shadow-[4px_0_24px_rgba(4,27,14,0.12)] text-white`}
    >
      <div>
        {/* Brand Header with Website Logo */}
        <div className={`px-3.5 py-4 border-b border-white/10 flex items-center ${collapsed ? 'justify-center' : 'gap-2.5'}`}>
          <div className="w-8.5 h-8.5 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0 shadow-sm">
            <img src={logoApp} alt="Logo SIM-KP" className="w-full h-full object-contain" />
          </div>
          {!collapsed && (
            <div className="min-w-0 flex flex-col leading-tight">
              <span className="text-white font-extrabold text-[13px] tracking-tight truncate">
                SIM-KP FTI
              </span>
              <span className="text-emerald-200/70 font-medium text-[10px] truncate mt-0.5">
                Universitas Andalas
              </span>
            </div>
          )}
        </div>

        {/* Role Badge */}
        {!collapsed && (
          <div className="px-3.5 pt-3 pb-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/12 text-emerald-100 text-[9.5px] font-bold tracking-wider uppercase max-w-full truncate">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
              <span className="truncate">{roleKey === 'dosen' ? 'Dosen FTI' : userPosition}</span>
            </span>
          </div>
        )}

        {/* Navigation */}
        <nav className="p-2.5 flex flex-col gap-0.5">
          {!collapsed && (
            <span className="px-2.5 pt-1 pb-1.5 text-[9.5px] font-bold tracking-[0.14em] text-emerald-200/45 uppercase">
              Menu Utama
            </span>
          )}
          {menuList.map((item) => {
            const isActive = activeMenu === item.id;
            const dynamicBadge =
              item.id === 'logbook' && ['dekan', 'kepalaKantor', 'kasi'].includes(roleKey)
                ? numericQueue > 0
                  ? numericQueue
                  : null
                : item.id === 'kepanitiaan' && roleKey !== 'dekan'
                ? kepanitiaanPending > 0
                  ? kepanitiaanPending
                  : null
                : item.badge;

            return (
              <button
                key={item.id}
                onClick={() => onSelectMenu(item.id)}
                title={collapsed ? item.label : undefined}
                className={`relative flex items-center ${
                  collapsed ? 'justify-center px-0' : 'justify-between px-3'
                } py-2 rounded-xl text-[11.5px] transition-all text-left cursor-pointer ${
                  isActive
                    ? 'bg-white text-[#08321b] font-bold shadow-sm'
                    : 'text-emerald-100/80 font-medium hover:bg-white/10 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <MenuIcon type={item.icon} />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </div>
                {dynamicBadge && !collapsed && (
                  <span
                    className={`text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-full shrink-0 ${
                      isActive
                        ? 'bg-[#0b3f22] text-white'
                        : 'bg-amber-400 text-slate-950'
                    }`}
                  >
                    {dynamicBadge}
                  </span>
                )}
                {dynamicBadge && collapsed && (
                  <span className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-amber-400" />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Controls */}
      <div className="p-2.5 border-t border-white/10 flex flex-col gap-1">
        <button
          onClick={onLogout}
          title={collapsed ? 'Keluar' : undefined}
          className={`flex items-center ${
            collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
          } py-2 rounded-xl text-[11px] font-semibold text-rose-200/90 hover:bg-rose-500/18 hover:text-white transition-colors cursor-pointer`}
        >
          <svg className="w-[15px] h-[15px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
          {!collapsed && <span>Keluar</span>}
        </button>

        <button
          onClick={() => setCollapsed((v) => !v)}
          title={collapsed ? 'Perbesar sidebar' : 'Perkecil sidebar'}
          className={`flex items-center ${
            collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
          } py-1.5 rounded-xl text-[11px] font-medium text-emerald-200/60 hover:text-white hover:bg-white/8 transition-colors cursor-pointer`}
        >
          <svg
            className={`w-3.5 h-3.5 transition-transform ${collapsed ? 'rotate-180' : ''}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
          {!collapsed && <span>Perkecil</span>}
        </button>
      </div>
    </aside>
  );
}

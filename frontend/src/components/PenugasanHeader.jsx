import { useEffect, useRef, useState } from 'react';
import ProfilePasswordModal from './ProfilePasswordModal';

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
};

export default function PenugasanHeader({
  user = null,
  activeMenu = 'penugasan',
  userName = 'Pengguna',
  userRole = 'Pegawai',
  userEmail = '',
  onLogout = () => {},
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const dropdownRef = useRef(null);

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
      <header className="h-14 px-5 md:px-7 flex justify-between items-center bg-white/85 backdrop-blur-xl sticky top-0 z-20 border-b border-slate-200/70">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-xs min-w-0">
          <span className="text-slate-400 font-semibold hidden sm:inline">SIM-KP</span>
          <span className="text-slate-300 hidden sm:inline">/</span>
          <span className="text-slate-900 font-bold truncate">
            {MENU_TITLES[activeMenu] || 'Manajemen Kinerja'}
          </span>
        </div>

        {/* Interactive User Profile Pill & Logout */}
        <div className="flex items-center gap-2">
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              title="Profil & Ganti Password"
              className="flex items-center gap-2.5 rounded-full bg-slate-50/90 hover:bg-emerald-50/70 border border-slate-200/75 hover:border-emerald-300/80 py-1 pl-1.5 pr-3 transition-colors cursor-pointer"
            >
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#115e36] to-[#072a16] text-white text-[10.5px] font-bold flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="hidden sm:flex items-center gap-2 leading-none">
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
                className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-xl z-40"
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

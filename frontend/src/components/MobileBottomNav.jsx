import Icon from './Icon';
import { getMenuListForRole, MenuIcon } from './PenugasanSidebar';

const SHORT_LABELS = {
  dashboard: 'Beranda',
  'penugasan-masuk': 'Masuk',
  penugasan: 'Tugas',
  riwayat: 'Riwayat',
  logbook: 'Logbook',
  kepanitiaan: 'Panitia',
  'validasi-kepanitiaan': 'LB Panitia',
  rekap: 'Rekap',
  'catatan-disiplin': 'Disiplin',
  Dashboard: 'Beranda',
  'Manajemen Akun & Hak Akses': 'Akun',
  'Jabatan, Unit Kerja & Tupoksi': 'Jabatan',
  'Impor Presensi': 'Presensi',
  Kepanitiaan: 'Panitia',
  'Audit Trail': 'Audit',
  'Riwayat Penugasan': 'Riwayat',
};

export default function MobileBottomNav({
  roleKey = 'dekan',
  userPosition = '',
  activeMenu = '',
  SubordinateSummary = 0,
  kepanitiaanPending = 0,
  onSelectMenu = () => {},
  superadminMenu = null,
}) {
  const numericQueue = Math.max(0, Number(SubordinateSummary) || 0);
  const numericKepanitiaan = Math.max(0, Number(kepanitiaanPending) || 0);

  const items = superadminMenu
    ? superadminMenu.map(([label, icon]) => ({
        id: label,
        label: SHORT_LABELS[label] || label,
        fullLabel: label,
        iconName: icon,
        badge: 0,
      }))
    : getMenuListForRole(roleKey, userPosition).map((item) => ({
        id: item.id,
        label: SHORT_LABELS[item.id] || item.label,
        fullLabel: item.label,
        iconType: item.icon,
        badge:
          item.id === 'logbook'
            ? numericQueue
            : item.id === 'kepanitiaan'
              ? numericKepanitiaan
              : 0,
      }));

  return (
    <nav
      aria-label="Navigasi bawah mobile"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-lg border-t border-slate-200/90 shadow-[0_-4px_20px_rgba(15,23,42,0.08)]"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="flex items-center overflow-x-auto px-1.5 py-1.5 gap-1">
        {items.map((item) => {
          const isActive = activeMenu === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={item.fullLabel}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelectMenu(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-w-[64px] flex-1 py-1.5 px-1.5 rounded-xl transition-all cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-[#0F5132] text-white font-bold shadow-xs'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 font-medium'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                {item.iconName ? (
                  <Icon name={item.iconName} size={17} />
                ) : (
                  <MenuIcon type={item.iconType} />
                )}
                {item.badge > 0 && (
                  <span
                    className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-[9.5px] font-extrabold flex items-center justify-center leading-none ${
                      isActive
                        ? 'bg-amber-300 text-slate-900'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </span>
              <span className="text-[10px] leading-tight truncate max-w-[72px]">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

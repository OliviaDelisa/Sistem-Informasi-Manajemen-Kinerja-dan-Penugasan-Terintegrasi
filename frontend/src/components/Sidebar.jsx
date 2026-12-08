import Icon from './Icon'
import logoApp from '../assets/logoapp.png'

export default function Sidebar({ role, collapsed, setCollapsed, activeMenu, setActiveMenu, onLogout, onClose }) {
  return (
    <aside
      style={{
        background: 'linear-gradient(180deg, #0b3f22 0%, #08321b 55%, #052212 100%)',
      }}
      className={`${
        onClose ? 'w-full h-dvh' : `${collapsed ? 'w-[68px]' : 'w-[232px]'} h-screen`
      } sticky top-0 overflow-y-auto overscroll-contain border-r border-emerald-950/50 flex flex-col justify-between shrink-0 transition-all duration-200 select-none shadow-[4px_0_24px_rgba(4,27,14,0.12)] text-white`}
    >
      <div>
        {/* Brand Logo Header */}
        <div className={`px-3.5 py-4 border-b border-white/10 flex items-center ${collapsed ? 'justify-center' : 'gap-2.5'}`}>
          <div className="w-8.5 h-8.5 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0 shadow-sm">
            <img src={logoApp} alt="Logo SIM-KP" className="w-full h-full object-contain" />
          </div>
          {!collapsed && (
            <div className="min-w-0 flex flex-col leading-tight">
              <strong className="text-[13px] font-extrabold text-white tracking-tight truncate">
                SIM-KP FTI
              </strong>
              <span className="text-[10px] font-medium text-emerald-200/70 truncate mt-0.5">
                Universitas Andalas
              </span>
            </div>
          )}
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Tutup menu" className="ml-auto grid size-11 shrink-0 place-items-center rounded-xl text-xl hover:bg-white/10">
              <span aria-hidden="true">&times;</span>
            </button>
          )}
        </div>

        {/* Role Pill */}
        {!collapsed && (
          <div className="px-3.5 pt-3 pb-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/12 text-emerald-100 text-[9.5px] font-bold tracking-wider uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span>{role.label || 'Superadmin'}</span>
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
          {role.menu.map(([label, icon]) => {
            const isActive = activeMenu === label
            return (
              <button
                key={label}
                onClick={() => setActiveMenu(label)}
                aria-current={isActive ? 'page' : undefined}
                title={collapsed ? label : undefined}
                className={`flex items-center ${
                  collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                } ${onClose ? 'min-h-11 text-sm' : 'py-2 text-[11.5px]'} rounded-xl transition-all text-left cursor-pointer ${
                  isActive
                    ? 'bg-white text-[#08321b] font-bold shadow-sm'
                    : 'text-emerald-100/80 font-medium hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon name={icon} size={16} />
                {!collapsed && <span className={onClose ? 'flex-1' : 'truncate flex-1'}>{label}</span>}
              </button>
            )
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
          } ${onClose ? 'min-h-11 text-sm' : 'py-2 text-[11px]'} rounded-xl font-semibold text-rose-200/90 hover:bg-rose-500/18 hover:text-white transition-colors cursor-pointer`}
        >
          <Icon name="logout" size={15} />
          {!collapsed && <span>Keluar</span>}
        </button>

        {!onClose && (
          <button
            onClick={() => setCollapsed(!collapsed)}
            title={collapsed ? 'Perbesar sidebar' : 'Perkecil sidebar'}
            className={`flex items-center ${
              collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
            } py-1.5 rounded-xl text-[11px] font-medium text-emerald-200/60 hover:text-white hover:bg-white/8 transition-colors cursor-pointer`}
          >
            <span className={`inline-flex transition-transform ${collapsed ? '-rotate-90' : 'rotate-90'}`}>
              <Icon name="chevron" size={14} />
            </span>
            {!collapsed && <span>Perkecil</span>}
          </button>
        )}
      </div>
    </aside>
  )
}

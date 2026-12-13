import Icon from './Icon'

export default function Topbar({ role, onOpenMenu, activeMenu, onLogout }) {
  const pageTitle = activeMenu || role.title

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

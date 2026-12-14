import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react'
import './App.css'
import './dashboard.css'
import LoginPage from './pages/LoginPage'
import { roleConfig } from './components/roleConfig'
import { loginRequest } from './services/authApi'
import { fetchJumlahMenunggu } from './services/kepanitiaanApi'
import { fetchSubordinates } from './services/logbookApi'
import { useNotification } from './context/NotificationContext'

// Code-splitting (Lighthouse Optimization): hanya LoginPage yang dimuat awal; seluruh halaman internal dimuat on-demand
const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const AccountManagementPage = lazy(() => import('./pages/AccountManagementPage'))
const PositionManagementPage = lazy(() => import('./pages/PositionManagementPage'))
const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage'))
const ImporPresensiPage = lazy(() => import('./pages/ImporPresensiPage'))
const PenugasanPimpinan = lazy(() => import('./pages/PenugasanPimpinan'))
const PenugasanMasuk = lazy(() => import('./pages/PenugasanMasuk'))
const RiwayatPenugasan = lazy(() => import('./pages/RiwayatPenugasan'))
const PenugasanSidebar = lazy(() => import('./components/PenugasanSidebar'))
const PenugasanHeader = lazy(() => import('./components/PenugasanHeader'))
const MobileBottomNav = lazy(() => import('./components/MobileBottomNav'))
const LogbookPage = lazy(() => import('./pages/LogbookPage'))
const KepanitiaanPage = lazy(() => import('./pages/KepanitiaanPage'))
const KepanitiaanSaya = lazy(() => import('./pages/KepanitiaanSaya'))
const DashboardKinerjaPage = lazy(() => import('./pages/DashboardKinerjaPage'))
const RekapKinerjaPage = lazy(() => import('./pages/RekapKinerjaPage'))
const CatatanDisiplinPage = lazy(() => import('./pages/CatatanDisiplinPage'))
const AuditTrailPage = lazy(() => import('./pages/AuditTrailPage'))
const ValidasiLogbookKepanitiaanPage = lazy(() => import('./pages/ValidasiLogbookKepanitiaanPage'))

function PageLoader() {
  return (
    <div className="flex-1 flex items-center justify-center min-h-[280px] p-8">
      <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-500">
        <span className="inline-block w-4 h-4 border-2 border-[#0F5132] border-t-transparent rounded-full animate-spin" />
        <span>Memuat halaman...</span>
      </div>
    </div>
  )
}

const AUTH_STORAGE_KEY = 'simkp_auth_user'
const WORK_PORTAL_ROLES = new Set(['dekan', 'kepalaKantor', 'kasi', 'tendik', 'dosen'])

const WORK_MENU_TO_PATH = {
  dashboard: '/dashboard',
  penugasan: '/manajemen-penugasan',
  'penugasan-masuk': '/penugasan-masuk',
  riwayat: '/riwayat-penugasan',
  logbook: '/logbook',
  'validasi-kepanitiaan': '/validasi-kepanitiaan',
  kepanitiaan: '/kepanitiaan',
  rekap: '/rekap-kinerja',
  'catatan-disiplin': '/catatan-disiplin',
}

const ADMIN_MENU_TO_PATH = {
  Dashboard: '/dashboard',
  'Manajemen Akun & Hak Akses': '/manajemen-akun',
  'Jabatan, Unit Kerja & Tupoksi': '/jabatan-tupoksi',
  'Impor Presensi': '/impor-presensi',
  Kepanitiaan: '/kepanitiaan',
  'Audit Trail': '/audit-trail',
  'Riwayat Penugasan': '/riwayat-penugasan',
  Logbook: '/logbook',
  'Logbook Kegiatan': '/logbook',
}

function readStoredUser() {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed && (parsed.id || parsed.id_pengguna) && parsed.roleKey) {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

function saveStoredUser(nextUser) {
  if (typeof window === 'undefined') return
  try {
    if (nextUser) {
      window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextUser))
    } else {
      window.localStorage.removeItem(AUTH_STORAGE_KEY)
    }
  } catch {
    // abaikan jika storage penuh / mode privat
  }
}

function getDefaultMenuForRole(roleKey) {
  if (roleKey === 'dosen') return 'kepanitiaan'
  if (WORK_PORTAL_ROLES.has(roleKey)) return 'dashboard'
  return 'Dashboard'
}

function getPathForMenu(menuId, riwayatId = null) {
  if ((menuId === 'riwayat' || menuId === 'Riwayat Penugasan') && riwayatId) {
    return `/riwayat-penugasan/${encodeURIComponent(riwayatId)}`
  }
  return WORK_MENU_TO_PATH[menuId] || ADMIN_MENU_TO_PATH[menuId] || '/dashboard'
}

function resolveMenuFromPath(pathname, roleKey) {
  const cleanPath = String(pathname || '/').replace(/\/+$/, '') || '/'
  const defaultMenu = getDefaultMenuForRole(roleKey)

  if (cleanPath === '/' || cleanPath === '/login') {
    return { menu: defaultMenu, riwayatId: null }
  }

  const riwayatDetailMatch = /^\/riwayat-penugasan\/(\d+)$/.exec(cleanPath)
  if (riwayatDetailMatch && WORK_PORTAL_ROLES.has(roleKey) && roleKey !== 'dosen') {
    return { menu: 'riwayat', riwayatId: Number(riwayatDetailMatch[1]) }
  }

  if (WORK_PORTAL_ROLES.has(roleKey)) {
    if (cleanPath === '/disiplin' || cleanPath === '/catatan-disiplin') {
      return { menu: roleKey === 'dekan' ? 'catatan-disiplin' : defaultMenu, riwayatId: null }
    }
    const found = Object.entries(WORK_MENU_TO_PATH).find(([, path]) => path === cleanPath)
    if (found) {
      const [menuKey] = found
      if (roleKey === 'dosen' && !['kepanitiaan', 'validasi-kepanitiaan'].includes(menuKey)) {
        return { menu: 'kepanitiaan', riwayatId: null }
      }
      if (roleKey === 'dekan' && menuKey === 'validasi-kepanitiaan') {
        return { menu: 'dashboard', riwayatId: null }
      }
      if (roleKey !== 'dekan' && menuKey === 'catatan-disiplin') {
        return { menu: defaultMenu, riwayatId: null }
      }
      return { menu: menuKey, riwayatId: null }
    }
    return { menu: defaultMenu, riwayatId: null }
  }

  const foundAdmin = Object.entries(ADMIN_MENU_TO_PATH).find(([, path]) => path === cleanPath)
  if (foundAdmin) {
    return { menu: foundAdmin[0], riwayatId: null }
  }
  return { menu: defaultMenu, riwayatId: null }
}

function App() {
  const mobileMenu = useRef(null)
  const logoutConfirmOpen = useRef(false)
  const { showSuccess, showError, showConfirm } = useNotification()
  const initialUser = readStoredUser()
  const initialRoute = initialUser && typeof window !== 'undefined'
    ? resolveMenuFromPath(window.location.pathname, initialUser.roleKey)
    : { menu: 'Dashboard', riwayatId: null }

  const [loggedIn, setLoggedIn] = useState(Boolean(initialUser))
  const [user, setUser] = useState(initialUser)
  const [activeMenu, setActiveMenu] = useState(initialRoute.menu)
  const [selectedRiwayatId, setSelectedRiwayatId] = useState(initialRoute.riwayatId)
  const [loginError, setLoginError] = useState('')
  const [SubordinateSummary, setSubordinateSummary] = useState(0)
  const [kepanitiaanPending, setKepanitiaanPending] = useState(0)
  const [accountSearchHint, setAccountSearchHint] = useState({ query: '', seq: 0 })

  const navigateMenu = useCallback((nextMenu, { riwayatId = null, replace = false } = {}) => {
    setActiveMenu(nextMenu)
    setSelectedRiwayatId(riwayatId)
    if (typeof window !== 'undefined') {
      const targetPath = getPathForMenu(nextMenu, riwayatId)
      const stateObj = { menu: nextMenu, riwayatId }
      if (replace) {
        window.history.replaceState(stateObj, '', targetPath)
      } else if (window.location.pathname !== targetPath) {
        window.history.pushState(stateObj, '', targetPath)
      }
    }
  }, [])

  // Sinkronkan URL awal saat sesi dipulihkan dari localStorage (misal saat refresh di '/')
  useEffect(() => {
    if (!loggedIn || !user || typeof window === 'undefined') return
    const expectedPath = getPathForMenu(activeMenu, selectedRiwayatId)
    if (window.location.pathname === '/' || window.location.pathname === '/login') {
      window.history.replaceState({ menu: activeMenu, riwayatId: selectedRiwayatId }, '', expectedPath)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn])

  // Dengarkan tombol Back (←) dan Forward (→) browser agar halaman ikut berpindah
  useEffect(() => {
    if (!loggedIn || !user || typeof window === 'undefined') return undefined
    const handlePopState = () => {
      const resolved = resolveMenuFromPath(window.location.pathname, user.roleKey)
      setActiveMenu(resolved.menu)
      setSelectedRiwayatId(resolved.riwayatId)
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [loggedIn, user])

  const role = {
    ...(roleConfig[user?.roleKey] || roleConfig.superadmin),
    name: user?.name,
    position: user?.roleKey === 'superadmin' ? 'Staf Kepegawaian' : user?.position
  }

  const handleQueueCountChange = useCallback((count) => {
    setSubordinateSummary(Math.max(0, Number(count) || 0))
  }, [])

  const fetchInitialQueueCount = useCallback(async (targetUser) => {
    const reviewerId = targetUser?.id ?? targetUser?.id_pengguna
    const roleSlug = String(targetUser?.roleKey || '').toLowerCase()

    if (!reviewerId || !['kepalakantor', 'kasi'].includes(roleSlug)) {
      setSubordinateSummary(0)
      return
    }

    try {
      const res = await fetchSubordinates(reviewerId)
      const list = Array.isArray(res)
        ? res
        : (res?.data || res?.subordinates || res?.bawahan || [])

      const totalQueue = list.reduce((sum, sub) => {
        if (sub?.canValidate === false) return sum
        const count =
          sub?.antrean ??
          sub?.jumlah_antrean ??
          sub?.jumlahAntrean ??
          sub?.pendingCount ??
          sub?.menunggu_validasi ??
          0
        return sum + (Number(count) || 0)
      }, 0)

      setSubordinateSummary(Math.max(0, totalQueue))
    } catch {
    }
  }, [])

  useEffect(() => {
    if (loggedIn && user) {
      fetchInitialQueueCount(user)
    } else {
      setSubordinateSummary(0)
    }
  }, [loggedIn, user, fetchInitialQueueCount])

  const refreshKepanitiaanPending = useCallback(async () => {
    const uid = user?.id ?? user?.id_pengguna
    if (!uid || !['kepalaKantor', 'kasi', 'tendik', 'dosen'].includes(user?.roleKey)) {
      setKepanitiaanPending(0)
      return
    }
    try {
      const res = await fetchJumlahMenunggu(uid)
      setKepanitiaanPending(Math.max(0, Number(res?.data?.jumlah) || 0))
    } catch {
      // badge boleh gagal diam-diam
    }
  }, [user])

  useEffect(() => {
    if (loggedIn) {
      refreshKepanitiaanPending()
    } else {
      setKepanitiaanPending(0)
    }
  }, [loggedIn, refreshKepanitiaanPending])

  async function handleLogin(credentials) {
    setLoginError('')
    try {
      const loggedInUser = await loginRequest(credentials)
      saveStoredUser(loggedInUser)
      setUser(loggedInUser)

      const resolved = typeof window !== 'undefined'
        ? resolveMenuFromPath(window.location.pathname, loggedInUser.roleKey)
        : { menu: getDefaultMenuForRole(loggedInUser.roleKey), riwayatId: null }

      navigateMenu(resolved.menu, { riwayatId: resolved.riwayatId, replace: true })
      setLoggedIn(true)
      if (!loggedInUser.wajibGantiPassword) {
        showSuccess(`Selamat datang, ${loggedInUser.name || loggedInUser.nama || loggedInUser.username || 'Pengguna'}.`, {
          title: 'Login Berhasil',
          autoClose: 1800,
        })
      }
    } catch (error) {
      const errorMessage = error.message || 'Username atau password salah.'
      setLoginError(errorMessage)
      let title = 'Login Gagal'
      if (error.locked || error.code === 'ACCOUNT_LOCKED') {
        title = 'Akun Terkunci Sementara'
      } else if (error.code === 'ACCOUNT_INACTIVE') {
        title = 'Akun Nonaktif'
      }
      showError(errorMessage, { title })
    }
  }

  async function handleLogout() {
    if (logoutConfirmOpen.current) return
    logoutConfirmOpen.current = true
    try {
      const confirmed = await showConfirm(
        'Apakah Anda yakin ingin keluar dari sistem?',
        {
          title: 'Konfirmasi Keluar',
          type: 'warning',
          confirmText: 'Ya, Keluar',
          cancelText: 'Batal',
        },
      )
      if (!confirmed) return
      saveStoredUser(null)
      setUser(null)
      setLoggedIn(false)
      setSelectedRiwayatId(null)
      setSubordinateSummary(0)
      setKepanitiaanPending(0)
      setLoginError('')
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '/')
      }
    } finally {
      logoutConfirmOpen.current = false
    }
  }

  function handleOpenRiwayatDetail(idPenugasan) {
    navigateMenu('riwayat', { riwayatId: idPenugasan })
  }

  if (!loggedIn) {
    return <LoginPage onLogin={handleLogin} error={loginError} />
  }

  if (user?.wajibGantiPassword) {
    return (
      <Suspense fallback={<PageLoader />}>
        <ChangePasswordPage user={user} onChanged={() => {
          const updatedUser = { ...user, wajibGantiPassword: false }
          saveStoredUser(updatedUser)
          setUser(updatedUser)
          showSuccess('Password berhasil diganti. Silakan lanjutkan menggunakan sistem.', { title: 'Password Diperbarui' })
        }} />
      </Suspense>
    )
  }

  if (['dekan', 'kepalaKantor', 'kasi', 'tendik', 'dosen'].includes(user?.roleKey)) {
    const showKepanitiaanDekan = activeMenu === 'kepanitiaan' && (user.roleKey === 'dekan' || user.roleKey === 'kepalaKantor')
    const showKepanitiaanSaya = activeMenu === 'kepanitiaan' && user.roleKey !== 'dekan' && user.roleKey !== 'kepalaKantor'
    const closeMobileMenu = () => mobileMenu.current?.close()
    const sidebarProps = {
      roleKey: user.roleKey,
      userPosition: user.position || role.label,
      activeMenu,
      SubordinateSummary,
      kepanitiaanPending,
      onSelectMenu: (menuId) => {
        closeMobileMenu()
        navigateMenu(menuId, { riwayatId: null })
      },
      onLogout: () => {
        closeMobileMenu()
        handleLogout()
      },
    }
    return (
      <Suspense fallback={<PageLoader />}>
        <div className="work-portal flex min-h-screen bg-[#F4F7F5]">
          <div className="hidden md:block">
            <PenugasanSidebar {...sidebarProps} />
          </div>
          <div className="flex-1 flex flex-col min-w-0 pb-20 md:pb-0 md:overflow-x-hidden">
            <PenugasanHeader
              user={user}
              userId={user.id}
              roleKey={user.roleKey}
              activeMenu={activeMenu}
              userName={user.name}
              userRole={user.position || role.label}
              userEmail={user.username}
              onOpenRiwayatDetail={handleOpenRiwayatDetail}
              onLogout={handleLogout}
            />
            <Suspense fallback={<PageLoader />}>
              {activeMenu === 'dashboard' && user.roleKey !== 'dosen' && (
                <DashboardKinerjaPage user={user} onNavigate={(menuId) => navigateMenu(menuId)} />
              )}
              {activeMenu === 'penugasan' && user.roleKey !== 'dosen' && (
                <PenugasanPimpinan
                  user={user}
                  onOpenRiwayatDetail={handleOpenRiwayatDetail}
                />
              )}
              {activeMenu === 'penugasan-masuk' && user.roleKey !== 'dosen' && (
                <PenugasanMasuk user={user} onOpenRiwayatDetail={handleOpenRiwayatDetail} />
              )}
              {activeMenu === 'riwayat' && user.roleKey !== 'dosen' && (
                <RiwayatPenugasan
                  user={user}
                  initialSelectedId={selectedRiwayatId}
                  onClearSelectedId={() => navigateMenu('riwayat', { riwayatId: null })}
                />
              )}
              {activeMenu === 'logbook' && user.roleKey !== 'dosen' && (
                <LogbookPage
                  user={user}
                  onQueueCountChange={handleQueueCountChange}
                />
              )}
              {activeMenu === 'validasi-kepanitiaan' && user.roleKey !== 'dekan' && (
                <ValidasiLogbookKepanitiaanPage user={user} />
              )}
              {showKepanitiaanDekan && <KepanitiaanPage user={user} />}
              {showKepanitiaanSaya && (
                <KepanitiaanSaya user={user} onResponded={refreshKepanitiaanPending} />
              )}
              {activeMenu === 'rekap' && user.roleKey !== 'dosen' && (
                <RekapKinerjaPage user={user} />
              )}
              {activeMenu === 'catatan-disiplin' && user.roleKey === 'dekan' && (
                <CatatanDisiplinPage user={user} />
              )}
              {(
                (user.roleKey === 'dosen' && !['kepanitiaan', 'validasi-kepanitiaan'].includes(activeMenu)) ||
                (user.roleKey === 'dekan' && activeMenu === 'validasi-kepanitiaan') ||
                (user.roleKey !== 'dekan' && activeMenu === 'catatan-disiplin') ||
                (!['dashboard', 'penugasan', 'penugasan-masuk', 'riwayat', 'logbook', 'validasi-kepanitiaan', 'rekap', 'catatan-disiplin'].includes(activeMenu) && !showKepanitiaanDekan && !showKepanitiaanSaya)
              ) && (
                <div className="p-12 flex flex-col items-center justify-center min-h-[360px] text-center">
                  <h2 className="text-lg font-bold text-slate-900">
                    Halaman tidak tersedia
                  </h2>
                  <button
                    onClick={() =>
                      navigateMenu(user.roleKey === 'dosen' ? 'kepanitiaan' : 'dashboard')
                    }
                    className="mt-4 px-4 py-2 rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#14532D] shadow-xs cursor-pointer"
                  >
                    {user.roleKey === 'dosen' ? 'Buka Kepanitiaan' : 'Buka Dashboard'}
                  </button>
                </div>
              )}
            </Suspense>
          </div>
          <MobileBottomNav
            roleKey={user.roleKey}
            userPosition={user.position || role.label}
            activeMenu={activeMenu}
            SubordinateSummary={SubordinateSummary}
            kepanitiaanPending={kepanitiaanPending}
            onSelectMenu={sidebarProps.onSelectMenu}
          />
        </div>
      </Suspense>
    )
  }

  const handleAdminNotificationClick = useCallback((notif) => {
    if (notif?.jenis === 'REQUEST_RESET_PASSWORD') {
      const targetQuery = String(notif.username_pengirim || notif.nama_pengirim || '').trim()
      if (targetQuery) {
        setAccountSearchHint({ query: targetQuery, seq: Date.now() })
      }
      navigateMenu('Manajemen Akun & Hak Akses')
    }
  }, [navigateMenu])

  let page
  if (activeMenu === 'Dashboard') page = <DashboardKinerjaPage user={user} onNavigate={(menuId) => navigateMenu(menuId)} />
  if (activeMenu === 'Manajemen Akun & Hak Akses') page = <AccountManagementPage actorId={user.id} initialSearch={accountSearchHint} />
  if (activeMenu === 'Jabatan, Unit Kerja & Tupoksi') page = <PositionManagementPage actorId={user.id} />
  if (activeMenu === 'Impor Presensi') page = <ImporPresensiPage user={user} />
  if (activeMenu === 'Kepanitiaan') page = <KepanitiaanPage user={user} />
  if (activeMenu === 'Validasi Logbook Kepanitiaan' && user?.roleKey !== 'superadmin') page = <ValidasiLogbookKepanitiaanPage user={user} />
  if (activeMenu === 'Audit Trail') page = <AuditTrailPage user={user} />
  if (user.roleKey !== 'superadmin' && (activeMenu === 'Penugasan' || activeMenu === 'Penugasan Saya')) page = <PenugasanPimpinan user={user} />
  if (user.roleKey !== 'superadmin' && activeMenu === 'Penugasan Masuk') page = <PenugasanMasuk user={user} />
  if (activeMenu === 'Riwayat Penugasan') page = <RiwayatPenugasan user={user} />
  if (activeMenu === 'Logbook' || activeMenu === 'Logbook Kegiatan' || activeMenu === 'logbook') {
    page = <LogbookPage user={user} onQueueCountChange={handleQueueCountChange} />
  }

  return (
    <Suspense fallback={<PageLoader />}>
      <DashboardPage
        role={role}
        userId={user.id}
        activeMenu={activeMenu}
        setActiveMenu={(menuId) => navigateMenu(menuId)}
        onLogout={handleLogout}
        onSelectNotification={handleAdminNotificationClick}
        page={<Suspense fallback={<PageLoader />}>{page}</Suspense>}
      />
    </Suspense>
  )
}

export default App

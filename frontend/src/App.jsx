import { useState, useEffect, useCallback } from 'react'
import './App.css'
import './dashboard.css'
import DashboardPage from './pages/DashboardPage'
import LoginPage from './pages/LoginPage'
import { roleConfig } from './components/roleConfig'
import { loginRequest } from './services/authApi'
import AccountManagementPage from './pages/AccountManagementPage'
import PositionManagementPage from './pages/PositionManagementPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import ImporPresensiPage from './pages/ImporPresensiPage'
import PenugasanPimpinan from './pages/PenugasanPimpinan'
import PenugasanMasuk from './pages/PenugasanMasuk'
import RiwayatPenugasan from './pages/RiwayatPenugasan'
import PenugasanSidebar from './components/PenugasanSidebar'
import PenugasanHeader from './components/PenugasanHeader'
import LogbookPage from './pages/LogbookPage'
import KepanitiaanPage from './pages/KepanitiaanPage'
import KepanitiaanSaya from './pages/KepanitiaanSaya'
import DashboardKinerjaPage from './pages/DashboardKinerjaPage'
import RekapKinerjaPage from './pages/RekapKinerjaPage'
import RekomendasiSpkPage from './pages/RekomendasiSpkPage'
import DisiplinPage from './pages/DisiplinPage'
import CatatanDisiplinPage from './pages/CatatanDisiplinPage'
import LaporanPage from './pages/LaporanPage'
import AuditTrailPage from './pages/AuditTrailPage'
import ValidasiLogbookKepanitiaanPage from './pages/ValidasiLogbookKepanitiaanPage'
import { fetchJumlahMenunggu } from './services/kepanitiaanApi'
import { fetchSubordinates, fetchDekanAssignedLogbooks } from './services/logbookApi'

function App() {
  const [loggedIn, setLoggedIn] = useState(false)
  const [user, setUser] = useState(null)
  const [activeMenu, setActiveMenu] = useState('Dashboard')
  const [selectedRiwayatId, setSelectedRiwayatId] = useState(null)
  const [prefillAssignment, setPrefillAssignment] = useState(null)
  const [loginError, setLoginError] = useState('')
  const [SubordinateSummary, setSubordinateSummary] = useState(0)
  const [kepanitiaanPending, setKepanitiaanPending] = useState(0)

  const role = {
    ...(roleConfig[user?.roleKey] || roleConfig.superadmin),
    name: user?.name,
    position: user?.roleKey === 'superadmin' ? 'SDM' : user?.position
  }

  const handleQueueCountChange = useCallback((count) => {
    setSubordinateSummary(Math.max(0, Number(count) || 0))
  }, [])

  const fetchInitialQueueCount = useCallback(async (targetUser) => {
    const reviewerId = targetUser?.id ?? targetUser?.id_pengguna
    const roleSlug = String(targetUser?.roleKey || '').toLowerCase()

    if (!reviewerId || !['dekan', 'kepalakantor', 'kasi'].includes(roleSlug)) {
      setSubordinateSummary(0)
      return
    }

    try {
      if (roleSlug === 'dekan') {
        const res = await fetchDekanAssignedLogbooks(reviewerId)
        const list = Array.isArray(res) ? res : (res?.data || [])
        const pendingCount = list.filter((item) => {
          const st = String(item?.statusKey || item?.status || '').toLowerCase()
          return st === 'review' || st === 'menunggu verifikasi' || st === 'menunggu_validasi' || st === 'diajukan'
        }).length
        setSubordinateSummary(Math.max(0, pendingCount))
      } else {
        const res = await fetchSubordinates(reviewerId)
        const list = Array.isArray(res)
          ? res
          : (res?.data || res?.subordinates || res?.bawahan || [])

        const totalQueue = list.reduce((sum, sub) => {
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
      }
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
      setUser(loggedInUser)
      setSelectedRiwayatId(null)

      const wantsCatatanDisiplin =
        typeof window !== 'undefined' && window.location.pathname === '/catatan-disiplin'

      if (loggedInUser.roleKey === 'dekan') {
        setActiveMenu(wantsCatatanDisiplin ? 'catatan-disiplin' : 'penugasan')
      } else {
        if (wantsCatatanDisiplin && typeof window !== 'undefined') {
          window.history.replaceState({}, '', '/')
        }
        if (
          loggedInUser.roleKey === 'kepalaKantor' ||
          loggedInUser.roleKey === 'kasi' ||
          loggedInUser.roleKey === 'tendik'
        ) {
          setActiveMenu('penugasan-masuk')
        } else if (loggedInUser.roleKey === 'dosen') {
          setActiveMenu('riwayat')
        } else {
          setActiveMenu('Dashboard')
        }
      }

      setLoggedIn(true)
    } catch (error) {
      setLoginError(error.message)
    }
  }

  function handleLogout() {
    setUser(null)
    setLoggedIn(false)
    setSelectedRiwayatId(null)
    setSubordinateSummary(0)
  }

  function handleOpenRiwayatDetail(idPenugasan) {
    setSelectedRiwayatId(idPenugasan)
    setActiveMenu('riwayat')
  }

  function handleSelectSpkCandidate(prefill) {
    setPrefillAssignment(prefill)
    setActiveMenu('penugasan')
  }

  if (!loggedIn) {
    return <LoginPage onLogin={handleLogin} error={loginError} />
  }

  if (user?.wajibGantiPassword) {
    return <ChangePasswordPage user={user} onChanged={() => setUser({ ...user, wajibGantiPassword: false })} />
  }

  if (['dekan', 'kepalaKantor', 'kasi', 'tendik', 'dosen'].includes(user?.roleKey)) {
    const showKepanitiaanDekan = activeMenu === 'kepanitiaan' && user.roleKey === 'dekan'
    const showKepanitiaanSaya = activeMenu === 'kepanitiaan' && user.roleKey !== 'dekan'
    return (
      <div className="flex min-h-screen bg-[#F4F7F5]">
        <PenugasanSidebar
          roleKey={user.roleKey}
          userPosition={user.position || role.label}
          activeMenu={activeMenu}
          SubordinateSummary={SubordinateSummary}
          kepanitiaanPending={kepanitiaanPending}
          onSelectMenu={(menuId) => {
            setSelectedRiwayatId(null)
            setActiveMenu(menuId)
            if (typeof window !== 'undefined') {
              const targetPath = menuId === 'catatan-disiplin' ? '/catatan-disiplin' : '/'
              if (window.location.pathname !== targetPath) {
                window.history.pushState({}, '', targetPath)
              }
            }
          }}
          onLogout={handleLogout}
        />
        <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
          <PenugasanHeader
            userId={user.id}
            roleKey={user.roleKey}
            activeMenu={activeMenu}
            userName={user.name}
            userRole={user.position || role.label}
            userEmail={user.username}
            onOpenRiwayatDetail={handleOpenRiwayatDetail}
            onLogout={handleLogout}
          />
          {activeMenu === 'dashboard' && (
            <DashboardKinerjaPage user={user} onNavigate={setActiveMenu} />
          )}
          {activeMenu === 'penugasan' && (
            <PenugasanPimpinan
              user={user}
              onOpenRiwayatDetail={handleOpenRiwayatDetail}
              prefillAssignment={prefillAssignment}
              onConsumePrefill={() => setPrefillAssignment(null)}
            />
          )}
          {activeMenu === 'penugasan-masuk' && (
            <PenugasanMasuk user={user} onOpenRiwayatDetail={handleOpenRiwayatDetail} />
          )}
          {activeMenu === 'riwayat' && (
            <RiwayatPenugasan
              user={user}
              initialSelectedId={selectedRiwayatId}
              onClearSelectedId={() => setSelectedRiwayatId(null)}
            />
          )}
          {activeMenu === 'logbook' && (
            <LogbookPage
              user={user}
              onQueueCountChange={handleQueueCountChange}
            />
          )}
          {activeMenu === 'validasi-kepanitiaan' && <ValidasiLogbookKepanitiaanPage user={user} />}
          {showKepanitiaanDekan && <KepanitiaanPage user={user} />}
          {showKepanitiaanSaya && (
            <KepanitiaanSaya user={user} onResponded={refreshKepanitiaanPending} />
          )}
          {activeMenu === 'rekap' && (
            <RekapKinerjaPage user={user} onOpenLaporan={() => setActiveMenu('laporan')} />
          )}
          {activeMenu === 'spk' && ['dekan', 'kepalaKantor', 'kasi'].includes(user.roleKey) && (
            <RekomendasiSpkPage
              user={user}
              onSelectCandidateForAssignment={handleSelectSpkCandidate}
            />
          )}
          {activeMenu === 'disiplin' && user.roleKey === 'kepalaKantor' && (
            <DisiplinPage user={user} />
          )}
          {activeMenu === 'catatan-disiplin' && user.roleKey === 'dekan' && (
            <CatatanDisiplinPage user={user} />
          )}
          {activeMenu === 'laporan' && (
            <LaporanPage user={user} />
          )}
          {!['dashboard', 'penugasan', 'penugasan-masuk', 'riwayat', 'logbook', 'validasi-kepanitiaan', 'rekap', 'spk', 'disiplin', 'catatan-disiplin', 'laporan'].includes(activeMenu) && !showKepanitiaanDekan && !showKepanitiaanSaya && (
            <div className="p-12 flex flex-col items-center justify-center min-h-[360px] text-center">
              <h2 className="text-lg font-bold text-slate-900">
                {activeMenu.charAt(0).toUpperCase() + activeMenu.slice(1)}
              </h2>
              <button
                onClick={() =>
                  setActiveMenu(
                    user.roleKey === 'dekan'
                      ? 'penugasan'
                      : user.roleKey === 'dosen'
                      ? 'riwayat'
                      : 'penugasan-masuk'
                  )
                }
                className="mt-4 px-4 py-2 rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#14532D] shadow-xs cursor-pointer"
              >
                Buka Modul Utama
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  let page
  if (activeMenu === 'Dashboard') page = <DashboardKinerjaPage user={user} onNavigate={setActiveMenu} />
  if (activeMenu === 'Manajemen Akun & Hak Akses') page = <AccountManagementPage />
  if (activeMenu === 'Jabatan, Unit Kerja & Tupoksi') page = <PositionManagementPage />
  if (activeMenu === 'Impor Presensi') page = <ImporPresensiPage user={user} />
  if (activeMenu === 'Kepanitiaan') page = <KepanitiaanPage user={user} />
  if (activeMenu === 'Validasi Logbook Kepanitiaan' && user?.roleKey !== 'superadmin') page = <ValidasiLogbookKepanitiaanPage user={user} />
  if (activeMenu === 'Audit Trail') page = <AuditTrailPage user={user} />
  if (activeMenu === 'Penugasan' || activeMenu === 'Penugasan Saya') page = <PenugasanPimpinan user={user} />
  if (activeMenu === 'Penugasan Masuk') page = <PenugasanMasuk user={user} />
  if (activeMenu === 'Riwayat Penugasan') page = <RiwayatPenugasan user={user} />
  if (activeMenu === 'Logbook' || activeMenu === 'Logbook Kegiatan' || activeMenu === 'logbook') {
    page = <LogbookPage user={user} onQueueCountChange={handleQueueCountChange} />
  }

  return (
    <DashboardPage
      role={role}
      activeMenu={activeMenu}
      setActiveMenu={setActiveMenu}
      onLogout={handleLogout}
      page={page}
    />
  )
}

export default App

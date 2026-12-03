import { useEffect, useState } from 'react'
import Sidebar from '../components/Sidebar'
import Topbar from '../components/Topbar'
import MetricCard from '../components/MetricCard'
import { getDashboardSummary } from '../services/managementApi'

const emptySummary = { totalUsers: 0, totalUnits: 0, totalRoles: 0, totalPositions: 0, usersByRole: [] }

export default function DashboardPage({ role, activeMenu, setActiveMenu, onLogout, page }) {
  const [collapsed, setCollapsed] = useState(false)
  const [summary, setSummary] = useState(emptySummary)
  const [error, setError] = useState('')

  useEffect(() => {
    getDashboardSummary()
      .then(({ summary: loadedSummary }) => setSummary(loadedSummary))
      .catch((requestError) => setError(requestError.message))
  }, [])

  const roleUsers = summary.usersByRole.find((item) => item.roleName === role.label)?.total || 0
  const metrics = [
    { label: 'Pengguna Terdaftar', value: role.roleKey === 'superadmin' ? summary.totalUsers : roleUsers, note: 'Akun aktif', icon: 'users' },
    { label: 'Unit Kerja', value: summary.totalUnits, note: 'Struktur aktif', icon: 'briefcase' },
    { label: 'Jabatan', value: summary.totalPositions, note: 'Jabatan terdaftar', icon: 'activity' },
    { label: 'Role Sistem', value: summary.totalRoles, note: 'Hak akses', icon: 'shield' },
  ]

  return (
    <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <Sidebar role={role} collapsed={collapsed} setCollapsed={setCollapsed} activeMenu={activeMenu} setActiveMenu={setActiveMenu} onLogout={onLogout} />
      <div className="main-area">
        <Topbar role={role} setCollapsed={setCollapsed} activeMenu={activeMenu} onLogout={onLogout} />
        <main className="dashboard-content">
          {page || (
            <section className="page-section">
              <div className="page-heading">
                <h1>Dashboard</h1>
              </div>

              {error && <div className="page-message error-message">{error}</div>}

              <div className="metric-grid">{metrics.map((metric) => <MetricCard key={metric.label} {...metric} />)}</div>

              <div className="panel-grid">
                <div className="data-panel">
                  <div className="panel-header">
                    <h3>Distribusi Pengguna per Role</h3>
                    <span>Aktif</span>
                  </div>
                  <ul className="role-list">
                    {summary.usersByRole.length ? summary.usersByRole.map((item) => (
                      <li key={item.roleName}>
                        <span>{item.roleName}</span>
                        <strong>{item.total}</strong>
                      </li>
                    )) : (
                      <li><span>Belum ada data</span><strong>0</strong></li>
                    )}
                  </ul>
                </div>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  )
}

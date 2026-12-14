import { useNotification } from '../context/NotificationContext'
import { useEffect, useMemo, useRef, useState } from 'react'
import AccountForm from '../components/AccountForm'
import './organization.css'
import {
  createUser,
  getPositions,
  getUnits,
  getUsers,
  resetUserPassword,
  updateUser,
} from '../services/managementApi'

const roleBadgeColors = new Map([
  ['Superadmin', 'border-violet-200 bg-violet-50 text-violet-800'],
  ['Dekan / Wakil Dekan', 'border-blue-200 bg-blue-50 text-blue-800'],
  ['Kepala Kantor', 'border-amber-200 bg-amber-50 text-amber-900'],
  ['Kasi', 'border-emerald-200 bg-emerald-50 text-emerald-800'],
  ['Dosen', 'border-cyan-200 bg-cyan-50 text-cyan-900'],
  ['Tendik', 'border-rose-200 bg-rose-50 text-rose-800'],
])

export default function AccountManagementPage({ actorId, initialSearch = null }) {
  const [users, setUsers] = useState([])
  const [units, setUnits] = useState([])
  const [positions, setPositions] = useState([])
  const [roles, setRoles] = useState([])
  const [showForm, setShowForm] = useState(false)
  const [editingUser, setEditingUser] = useState(null)
  const { showSuccess, showError, showWarning } = useNotification()
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [unitFilter, setUnitFilter] = useState('all')
  const [unassignedFilter, setUnassignedFilter] = useState(false)
  const [temporaryCredential, setTemporaryCredential] = useState(null)
  const [resetTarget, setResetTarget] = useState(null)
  const [resetPending, setResetPending] = useState(false)
  const resetDialog = useRef(null)

  useEffect(() => {
    if (resetTarget && !resetDialog.current?.open) resetDialog.current?.showModal()
  }, [resetTarget])

  useEffect(() => {
    if (initialSearch?.seq && initialSearch?.query) {
      setSearch(initialSearch.query)
      setRoleFilter('all')
      setUnitFilter('all')
      setUnassignedFilter(false)
    }
  }, [initialSearch?.seq, initialSearch?.query])

  useEffect(() => {
    Promise.all([getUsers(), getUnits(), getPositions()])
      .then(([userPayload, unitPayload, positionPayload]) => {
        setUsers(userPayload.users || [])
        setRoles(userPayload.roles || [])
        setUnits(unitPayload.units || [])
        setPositions(positionPayload.positions || [])
      })
      .catch((error) => showError(error.message))
  }, [showError])

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase()
    return users.filter((user) => {
      const matchesSearch = !query || [user.nama, user.username].some((value) => value?.toLowerCase().includes(query))
      const matchesRole = roleFilter === 'all' || String(user.id_role) === roleFilter
      const matchesUnit = unitFilter === 'all' || String(user.id_unit) === unitFilter
      const matchesUnassigned = !unassignedFilter || !user.id_atasan
      return matchesSearch && matchesRole && matchesUnit && matchesUnassigned
    })
  }, [users, search, roleFilter, unitFilter, unassignedFilter])

  async function refreshUsers() {
    const response = await getUsers()
    setUsers(response.users || [])
    setRoles(response.roles || [])
  }

  async function handleSubmit(form) {
    try {
      if (editingUser) {
        await updateUser(editingUser.id_pengguna, {
          nama: form.nama,
          username: form.username,
          password: form.password && form.password.trim() ? form.password.trim() : undefined,
          jenisPengguna: form.jenisPengguna,
          nidn: form.jenisPengguna === 'dosen' ? form.nidn : '',
          idUnit: Number(form.idUnit),
          idJabatan: Number(form.idJabatan),
          statusAkun: form.statusAkun,
        }, actorId)
        showSuccess('Akun berhasil diperbarui.')
      } else {
        setTemporaryCredential(null)
        await createUser(form, actorId)
        setTemporaryCredential({ username: form.username, password: form.password })
        showSuccess('Akun berhasil ditambahkan.')
      }
      setShowForm(false)
      setEditingUser(null)
      await refreshUsers()
    } catch (error) {
      showError(error.message)
      throw error
    }
  }

  async function handleReset(event) {
    event.preventDefault()
    if (!resetTarget || resetPending) return

    setResetPending(true)
    try {
      const result = await resetUserPassword(resetTarget.id_pengguna, actorId)
      const username = result.user.username
      resetDialog.current?.close()
      if (result.email.sent) {
        setTemporaryCredential(null)
        showSuccess(`Password berhasil direset. Email berisi password sementara dikirim ke ${username}.`)
      } else {
        setTemporaryCredential({ username, password: result.temporaryPassword })
        const instructions = {
          SMTP_NOT_CONFIGURED: 'SMTP belum dikonfigurasi.',
          INVALID_RECIPIENT: 'Alamat email akun tidak valid.',
          SMTP_UNREACHABLE: 'Backend tidak dapat terhubung ke server email.',
          SMTP_AUTH_FAILED: 'Server email menolak login akun pengirim.',
        }
        const reason = instructions[result.email.reason] ?? 'Layanan email belum berhasil mengirim pesan.'
        showWarning(`Password berhasil direset, tetapi email gagal dikirim. ${reason} Salin password sementara dari halaman ini.`)
      }
    } catch (error) {
      resetDialog.current?.close()
      showError(error.message)
    } finally {
      setResetPending(false)
    }
  }

  function openCreateForm() {
    setEditingUser(null)
    setShowForm(true)
  }

  function openEditForm(user) {
    setEditingUser(user)
    setShowForm(true)
  }

  const formValues = editingUser ? {
    nama: editingUser.nama,
    username: editingUser.username,
    password: '',
    jenisPengguna: editingUser.jenis_pengguna,
    nidn: editingUser.nidn || '',
    idUnit: editingUser.id_unit,
    idJabatan: editingUser.id_jabatan,
    idPengguna: editingUser.id_pengguna,
    idRole: editingUser.id_role,
    statusAkun: editingUser.status_akun,
    bawahanAktif: editingUser.bawahan_aktif,
  } : {}

  return (
    <section className="page-section">
      <div className="page-heading">
        <h1>Manajemen Akun &amp; Hak Akses</h1>
        <button className="primary-button page-action" onClick={openCreateForm}>+ Tambah Akun</button>
      </div>


      <div className="toolbar-panel">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Cari nama atau username"
          placeholder="Cari nama atau username..."
        />
        <select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
          <option value="all">Semua hak akses</option>
          {roles.map((role) => <option key={role.id_role} value={role.id_role}>{role.nama_role}</option>)}
        </select>
        <select value={unitFilter} onChange={(event) => setUnitFilter(event.target.value)}>
          <option value="all">Semua unit</option>
          {units.filter((unit) => unit.kode_unit !== 'fakultas_fti').map((unit) => (
            <option key={unit.id_unit} value={unit.id_unit}>{unit.nama_unit}</option>
          ))}
        </select>
        <label className="account-unassigned-filter"><input type="checkbox" checked={unassignedFilter} onChange={(event) => setUnassignedFilter(event.target.checked)} /> Atasan belum ditentukan</label>
      </div>

      {temporaryCredential && <div className="org-temporary-password" role="status">
        <div><strong>Password sementara — salin sekarang</strong><span>{temporaryCredential.username} · {temporaryCredential.password}</span><small>Ini hanya ditampilkan satu kali. Pengguna wajib menggantinya saat masuk.</small></div>
        <button type="button" className="outline-button" onClick={() => navigator.clipboard.writeText(temporaryCredential.password).then(() => showSuccess('Password disalin ke clipboard.', { autoClose: 1500 })).catch(() => showError('Password tidak dapat disalin dari browser ini.'))}>Salin password</button>
        <button type="button" className="table-action" onClick={() => setTemporaryCredential(null)}>Tutup</button>
      </div>}

      <div className="data-panel">
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Tabel akun pengguna">
          <table>
            <thead>
              <tr>
                <th>Nama</th>
                <th>Username</th>
                <th>Hak akses</th>
                <th>Unit kerja</th>
                <th>Jabatan</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.length ? filteredUsers.map((user) => (
                <tr key={user.id_pengguna}>
                  <td><strong>{user.nama}</strong><small>{user.jenis_pengguna}</small></td>
                  <td>{user.username}</td>
                  <td>
                    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${roleBadgeColors.get(user.nama_role) || 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                      {user.nama_role}
                    </span>
                  </td>
                  <td>{user.nama_unit}</td>
                  <td>{user.nama_jabatan}</td>
                  <td><span className={`status-pill ${user.status_akun === 'aktif' ? '' : 'danger'}`}>{user.status_akun}</span></td>
                  <td className="table-actions">
                    <button className="table-action" onClick={() => openEditForm(user)}>Edit</button>
                    <button type="button" className="table-action danger" aria-haspopup="dialog" onClick={() => setResetTarget(user)}>
                      Reset Password
                    </button>
                  </td>
                </tr>
              )) : (
                <tr>
                  <td className="table-empty" colSpan="7">Tidak ada akun yang sesuai dengan pencarian atau filter.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <dialog
        ref={resetDialog}
        aria-labelledby="reset-password-title"
        onClose={() => setResetTarget(null)}
        onCancel={(event) => { if (resetPending) event.preventDefault() }}
        className="m-auto w-[calc(100%-24px)] max-w-md rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/50"
      >
        {resetTarget && (
          <form onSubmit={handleReset} className="space-y-4 p-4 sm:p-6">
            <h2 id="reset-password-title" className="text-base font-bold text-slate-900">Reset Password</h2>
            <div className="rounded-xl bg-slate-50 px-3 py-2.5">
              <p className="font-semibold text-slate-900">{resetTarget.nama}</p>
              <p className="wrap-anywhere text-xs text-slate-600">{resetTarget.username}</p>
            </div>
            <p className="text-sm text-slate-600">
              Password lama akan berhenti berlaku. Sistem akan mengirim password sementara ke email di atas.
              Pengguna wajib mengganti password saat masuk.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" autoFocus className="outline-button" disabled={resetPending} onClick={() => resetDialog.current?.close()}>Batal</button>
              <button type="submit" className="primary-button" disabled={resetPending}>
                {resetPending ? 'Mereset…' : 'Reset Password'}
              </button>
            </div>
          </form>
        )}
      </dialog>

      {showForm && <div className="org-modal-backdrop" onMouseDown={(event) => {
        if (event.target === event.currentTarget) { setShowForm(false); setEditingUser(null) }
      }}>
        <section className="org-modal account-modal" role="dialog" aria-modal="true" aria-label={editingUser ? 'Ubah akun pengguna' : 'Tambah akun pengguna'}>
          <div className="org-modal-heading">
            <h2>{editingUser ? 'Edit Akun Pengguna' : 'Tambah Akun Pengguna'}</h2>
            <button type="button" className="outline-button" onClick={() => { setShowForm(false); setEditingUser(null) }}>Tutup</button>
          </div>
          <AccountForm
            units={units}
            positions={positions}
            roles={roles}
            users={users}
            initialValues={formValues}
            submitText={editingUser ? 'Simpan perubahan' : 'Simpan akun'}
            title={editingUser ? 'Informasi akun' : 'Informasi akun baru'}
            onSubmit={handleSubmit}
            onCancel={() => { setShowForm(false); setEditingUser(null) }}
          />
        </section>
      </div>}

    </section>
  )
}

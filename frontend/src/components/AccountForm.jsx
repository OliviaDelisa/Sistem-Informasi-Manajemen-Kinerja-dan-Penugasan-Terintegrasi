import { useEffect, useState } from 'react'
import { checkUsername, getEligibleSupervisors } from '../services/managementApi'

const initialForm = {
  nama: '',
  username: '',
  password: '',
  jenisPengguna: 'tendik',
  nidn: '',
  idUnit: '',
  idJabatan: '',
  statusAkun: 'aktif',
}

function generatePassword() {
  const groups = [
    'ABCDEFGHJKLMNPQRSTUVWXYZ',
    'abcdefghijkmnopqrstuvwxyz',
    '23456789',
    '!@#$%&*',
  ]
  const alphabet = groups.join('')
  const values = new Uint8Array(18)
  window.crypto.getRandomValues(values)
  const password = [
    ...groups.map((group, index) => group[values[index] % group.length]),
    ...Array.from(values.slice(groups.length), (value) => alphabet[value % alphabet.length]),
  ]
  for (let index = password.length - 1; index > 0; index -= 1) {
    const swap = values[index] % (index + 1)
    const character = password[index]
    password[index] = password[swap]
    password[swap] = character
  }
  return password.join('')
}

export default function AccountForm({
  units = [], positions = [], roles = [], users = [], onSubmit, onCancel,
  initialValues = {}, submitText = 'Simpan akun', title = 'Informasi akun baru',
}) {
  const editing = Boolean(initialValues.idPengguna)
  const [form, setForm] = useState({
    ...initialForm,
    ...initialValues,
    jenisPengguna: initialValues.jenisPengguna || initialForm.jenisPengguna,
    password: initialValues.password ?? '',
  })
  const [supervisorResult, setSupervisorResult] = useState(null)
  const [selectedAtasanId, setSelectedAtasanId] = useState('')
  const [usernameAvailable, setUsernameAvailable] = useState(null)
  const [checkingUsername, setCheckingUsername] = useState(false)
  const [passwordGenerated, setPasswordGenerated] = useState(false)
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [localError, setLocalError] = useState('')
  const [statusConfirmModal, setStatusConfirmModal] = useState(null)
  const activeUnits = units.filter((unit) => (
    (unit.aktif || (editing && Number(unit.id_unit) === Number(initialValues.idUnit))) &&
    (unit.kode_unit !== 'fakultas_fti' ||
      (editing && Number(unit.id_unit) === Number(initialValues.idUnit)))
  ))
  const tendikOffice = activeUnits.find((unit) => unit.kode_unit === 'kantor_fti')
  const keepsExistingTendikUnit = editing && initialValues.jenisPengguna === 'tendik'
    && String(form.idUnit) === String(initialValues.idUnit)
  const unitId = form.jenisPengguna === 'tendik' && !keepsExistingTendikUnit
    ? tendikOffice?.id_unit ?? ''
    : form.idUnit
  const selectedUnit = activeUnits.find((unit) => String(unit.id_unit) === String(unitId))
  const inDepartment = form.jenisPengguna === 'dosen'
    && (selectedUnit?.kode_unit?.startsWith('departemen_') || /^Departemen\b/i.test(selectedUnit?.nama_unit ?? ''))
  const academicAtOffice = form.jenisPengguna === 'dosen' && selectedUnit?.kode_unit === 'kantor_fti'
  const matchingPositions = positions.filter((position) => {
    if (position.untuk_jenis !== form.jenisPengguna) return false
    if (editing && Number(position.id_jabatan) === Number(initialValues.idJabatan)
      && Number(unitId) === Number(initialValues.idUnit)) return true
    return position.aktif && (!inDepartment || position.untuk_departemen)
      && (!academicAtOffice || position.nama_role_bawaan === 'Dekan / Wakil Dekan')
  })
  const selectedPosition = matchingPositions.find((position) => String(position.id_jabatan) === String(form.idJabatan))
  const roleName = roles.some((role) => role.id_role === initialValues.idRole && role.nama_role === 'Superadmin')
    && selectedPosition?.id_jabatan === initialValues.idJabatan
    ? 'Superadmin'
    : selectedPosition?.nama_role_bawaan
  const supervisorKey = selectedPosition && unitId ? `${selectedPosition.id_jabatan}:${unitId}` : ''
  const supervisor = supervisorResult?.key === supervisorKey ? supervisorResult : null
  const eligibleSupervisors = supervisor?.supervisors || []
  const directSupervisor =
    supervisor?.automaticSupervisor ||
    eligibleSupervisors.find((item) => String(item.id_pengguna) === String(selectedAtasanId)) ||
    null
  const isAmbiguousUnresolved = Boolean(supervisor?.ambiguous && !directSupervisor)
  const missingRequiredSupervisor = !editing && !directSupervisor && supervisor?.parentJobs?.length > 0
  const usernameValue = form.username.trim().toLowerCase()
  const isUsernameEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(usernameValue)

  useEffect(() => {
    if (!supervisorKey) return
    let active = true
    const [positionId, selectedUnitId] = supervisorKey.split(':')
    getEligibleSupervisors(positionId, selectedUnitId, initialValues.idPengguna)
      .then((result) => {
        if (active) {
          setSupervisorResult({ key: supervisorKey, ...result })
          if (result.automaticSupervisor) {
            setSelectedAtasanId(String(result.automaticSupervisor.id_pengguna))
          } else if (result.supervisors?.length > 0) {
            setSelectedAtasanId(String(result.supervisors[0].id_pengguna))
          } else {
            setSelectedAtasanId('')
          }
        }
      })
      .catch((error) => {
        if (active) setSupervisorResult({ key: supervisorKey, error: error.message })
      })
    return () => { active = false }
  }, [supervisorKey, initialValues.idPengguna])

  useEffect(() => {
    const raw = form.username.trim()
    if (!raw || !isUsernameEmailValid) return undefined
    let active = true
    const timer = window.setTimeout(() => {
      checkUsername(usernameValue, initialValues.idPengguna)
        .then((result) => {
          if (active) setUsernameAvailable(result.available)
        })
        .catch((error) => {
          if (active) setLocalError(error.message)
        })
        .finally(() => {
          if (active) setCheckingUsername(false)
        })
    }, 350)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [form.username, initialValues.idPengguna, isUsernameEmailValid, usernameValue])

  const update = (event) => {
    const { name, value } = event.target
    if (['jenisPengguna', 'idUnit', 'idJabatan'].includes(name)) {
      setSupervisorResult(null)
      setSelectedAtasanId('')
    }
    setForm((current) => {
      const next = { ...current, [name]: value }
      if (name === 'jenisPengguna') {
        next.nidn = value === 'dosen' ? current.nidn : ''
        next.idUnit = ''
      }
      if (name === 'jenisPengguna' || name === 'idUnit') {
        next.idJabatan = ''
      }
      if (name === 'username') {
        setUsernameAvailable(null)
        setCheckingUsername(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))
      }
      if (name === 'password') setPasswordGenerated(false)
      return next
    })
    setLocalError('')
  }

  const updateNidn = (event) => {
    setForm((current) => ({ ...current, nidn: event.target.value.replace(/\D/g, '').slice(0, 10) }))
    setLocalError('')
  }

  const eligible = usernameAvailable === true && !checkingUsername

  function supervisorChain() {
    const first = users.find((item) => item.id_pengguna === directSupervisor.id_pengguna)
    if (!first) return ''
    const chain = []
    let current = first
    const visited = new Set()
    while (current && !visited.has(String(current.id_pengguna)) && chain.length < 20) {
      visited.add(String(current.id_pengguna))
      chain.push(`${current.nama} (${current.nama_jabatan})`)
      current = users.find((item) => String(item.id_pengguna) === String(current.id_atasan))
    }
    return [form.nama.trim() || 'Pegawai baru', ...chain].join(' → ')
  }

  async function submit(event) {
    event.preventDefault()
    setLocalError('')
    if (missingRequiredSupervisor && !isAmbiguousUnresolved) {
      setLocalError('Akun ini membutuhkan atasan langsung yang aktif sebelum bisa disimpan.')
      return
    }
    if (!unitId || !selectedPosition || !roleName || !supervisor || supervisor.error || isAmbiguousUnresolved) {
      setLocalError('Periksa unit kerja, jabatan, hak akses, dan atasan langsung sebelum menyimpan akun.')
      return
    }
    if (!eligible) {
      if (checkingUsername) {
        setLocalError('Sedang memeriksa username. Tunggu sebentar lalu simpan kembali.')
      } else if (usernameAvailable === false) {
        setLocalError('Username sudah digunakan. Pilih username lain.')
      } else {
        setLocalError('Username belum berhasil diverifikasi. Periksa koneksi backend lalu coba lagi.')
      }
      return
    }
    setSubmitting(true)
    try {
      await onSubmit({
        ...form,
        idUnit: unitId,
        idAtasan: directSupervisor?.id_pengguna ?? null,
        username: usernameValue,
      })
    } catch (error) {
      setLocalError(error.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="management-form account-form" onSubmit={submit}>
      <div className="form-section-title">{title}</div>
      {localError && <div className="org-form-error" role="alert">{localError}</div>}

      <section className="account-form-section">
        <h3>1. Data pegawai</h3>
        <label>Nama lengkap *<input name="nama" value={form.nama} onChange={update} required autoComplete="name" /></label>
        <fieldset className="org-choice-field">
          <legend>Jenis pengguna *</legend>
          <div className="org-choice-cards">
            {[['dosen', 'Dosen', 'Tenaga pendidik'], ['tendik', 'Tendik', 'Tenaga kependidikan']].map(([value, name, description]) => (
              <label className={form.jenisPengguna === value ? 'selected' : ''} key={value}>
                <input type="radio" name="jenisPengguna" value={value} checked={form.jenisPengguna === value} onChange={update} />
                <strong>{name}</strong><small>{description}</small>
              </label>
            ))}
          </div>
        </fieldset>
        {form.jenisPengguna === 'dosen' && (
          <label>NIDN *<input
            name="nidn"
            value={form.nidn}
            onChange={updateNidn}
            inputMode="numeric"
            pattern="[0-9]{1,10}"
            maxLength="10"
            required
          /></label>
        )}
      </section>

      <section className="account-form-section">
        <h3>2. Posisi di organisasi</h3>
        <label>Unit kerja *
          <select name="idUnit" value={unitId} onChange={update} required disabled={form.jenisPengguna === 'tendik'}>
            <option value="">{form.jenisPengguna === 'tendik' ? 'Kantor FTI belum tersedia' : 'Pilih unit kerja'}</option>
            {activeUnits.map((unit) => <option key={unit.id_unit} value={unit.id_unit}>{unit.nama_unit}</option>)}
          </select>
        </label>
        <label>Jabatan *<select name="idJabatan" value={form.idJabatan} onChange={update} required>
          <option value="">Pilih jabatan sesuai jenis pengguna</option>
          {matchingPositions.map((position) => <option key={position.id_jabatan} value={position.id_jabatan}>{position.nama_jabatan}</option>)}
        </select></label>
        <label>Atasan langsung
          {supervisor?.ambiguous && eligibleSupervisors.length > 1 ? (
            <select
              name="idAtasan"
              value={selectedAtasanId}
              onChange={(event) => {
                setSelectedAtasanId(event.target.value)
                setLocalError('')
              }}
              required
            >
              <option value="">Pilih atasan langsung</option>
              {eligibleSupervisors.map((item) => (
                <option key={item.id_pengguna} value={item.id_pengguna}>
                  {item.nama} ({item.nama_jabatan})
                </option>
              ))}
            </select>
          ) : (
            <input
              readOnly
              value={directSupervisor ? `${directSupervisor.nama} (${directSupervisor.nama_jabatan})` : ''}
              placeholder={supervisorKey ? 'Belum ada atasan langsung' : 'Pilih unit kerja dan jabatan'}
            />
          )}
        </label>
        {supervisorKey && !supervisor && <small className="form-hint">Mencari atasan langsung...</small>}
        {supervisor?.error && <div className="org-supervisor-warning">{supervisor.error}</div>}
        {supervisor && !supervisor.error && !directSupervisor && (
          <small className="form-hint">
            {missingRequiredSupervisor
              ? 'Tambahkan atau aktifkan akun atasannya sebelum menyimpan akun ini.'
              : 'Belum ada atasan langsung yang ditentukan.'}
          </small>
        )}
        {directSupervisor && <div className="org-chain-preview"><strong>Pratinjau rantai atasan</strong><span>{supervisorChain()}</span></div>}
      </section>

      <section className="account-form-section">
        <h3>3. Akun dan hak akses</h3>
        <label>Email / Username *
          <input
            type="email"
            name="username"
            value={form.username}
            onChange={update}
            placeholder="contoh: nama@gmail.com atau nama@unand.ac.id"
            required
            autoComplete="off"
          />
          {form.username.trim() && <small className={!isUsernameEmailValid ? 'org-username-taken' : usernameAvailable === true ? 'org-username-available' : usernameAvailable === false ? 'org-username-taken' : ''}>
            {!isUsernameEmailValid ? 'Masukkan alamat email yang valid' : checkingUsername ? 'Memeriksa email...' : usernameAvailable === true ? 'Email tersedia' : usernameAvailable === false ? 'Email sudah dipakai' : 'Email belum dapat diverifikasi'}
          </small>}
        </label>
        {editing && <label>Status akun<select name="statusAkun" value={form.statusAkun} onChange={(event) => {
          if (event.target.value === 'nonaktif' && Number(initialValues.bawahanAktif) > 0) {
            setStatusConfirmModal({
              mode: 'blocked',
              bawahanAktif: Number(initialValues.bawahanAktif),
            })
            return
          }
          if (event.target.value === 'nonaktif') {
            setStatusConfirmModal({ mode: 'confirm' })
            return
          }
          update(event)
        }}><option value="aktif">Aktif</option><option value="nonaktif">Nonaktif</option></select>
          {Number(initialValues.bawahanAktif) > 0 && <small className="form-hint">Akun ini masih memiliki {initialValues.bawahanAktif} bawahan aktif.</small>}
        </label>}
        <label>Hak akses
          <input readOnly value={roleName || ''} placeholder="Pilih jabatan untuk menentukan hak akses" />
          <small className="form-hint">Hak akses otomatis mengikuti jabatan.</small>
        </label>
        <label>{editing ? 'Password baru (opsional)' : 'Password sementara *'}
          <div className="org-password-field">
            <input type={passwordVisible ? 'text' : 'password'} name="password" value={form.password} onChange={update} minLength="12" required={!editing} autoComplete="new-password" />
            <button
              type="button"
              className="org-password-visibility"
              aria-label={passwordVisible ? 'Sembunyikan password' : 'Lihat password'}
              aria-pressed={passwordVisible}
              onClick={() => setPasswordVisible((visible) => !visible)}
            >
              {passwordVisible
                ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.7 10.7 0 0 1 12 5c5.5 0 9 7 9 7a15.8 15.8 0 0 1-3.1 3.8M6.2 6.2C3.9 7.7 3 12 3 12s3.5 7 9 7a9.7 9.7 0 0 0 3-.5" /></svg>
                : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12s3.5-7 9-7 9 7 9 7-3.5 7-9 7-9-7-9-7Z" /><circle cx="12" cy="12" r="2.5" /></svg>}
            </button>
            {!editing && <button type="button" className="outline-button" onClick={() => {
              setForm((current) => ({ ...current, password: generatePassword() }))
              setPasswordGenerated(true)
            }}>Buat password</button>}
          </div>
          {!editing && passwordGenerated
            ? <small className="form-hint">Password sementara harus minimal 12 karakter dan wajib diganti saat masuk pertama kali. <button type="button" className="org-copy-button" onClick={() => navigator.clipboard.writeText(form.password).then(() => setLocalError('Password disalin.')).catch(() => setLocalError('Password tidak dapat disalin dari browser ini.'))}>Salin</button></small>
            : <small className="form-hint">{editing ? 'Kosongkan jika tidak ingin mengganti password.' : 'Masukkan password sementara minimal 12 karakter atau buat dengan tombol di atas.'}</small>}
        </label>
      </section>

      <div className="form-actions account-form-actions">
        <button type="button" className="outline-button" onClick={onCancel}>Batal</button>
        <button type="submit" className="primary-button" disabled={submitting}>{submitting ? 'Menyimpan...' : submitText}</button>
      </div>

      {statusConfirmModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setStatusConfirmModal(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {statusConfirmModal.mode === 'blocked' ? (
              <>
                <h3 className="text-base font-bold text-slate-900">Tidak Dapat Menonaktifkan Akun</h3>
                {(form.nama || form.username) && (
                  <div className="rounded-xl bg-slate-50 px-3.5 py-2.5">
                    {form.nama && <p className="text-sm font-semibold text-slate-900">{form.nama}</p>}
                    {form.username && <p className="text-xs text-slate-600">{form.username}</p>}
                  </div>
                )}
                <p className="text-sm text-slate-600 leading-relaxed">
                  Akun ini masih memiliki <strong className="text-rose-700">{statusConfirmModal.bawahanAktif} bawahan aktif</strong>. Pindahkan bawahan terlebih dahulu sebelum menonaktifkan akun.
                </p>
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => setStatusConfirmModal(null)}
                    className="primary-button"
                  >
                    Mengerti
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-base font-bold text-slate-900">Nonaktifkan Akun</h3>
                {(form.nama || form.username) && (
                  <div className="rounded-xl bg-slate-50 px-3.5 py-2.5">
                    {form.nama && <p className="text-sm font-semibold text-slate-900">{form.nama}</p>}
                    {form.username && <p className="text-xs text-slate-600">{form.username}</p>}
                  </div>
                )}
                <p className="text-sm text-slate-600 leading-relaxed">
                  Akun yang dinonaktifkan tidak dapat digunakan untuk login kembali. Riwayat aktivitas dan data sebelumnya tetap tersimpan.
                </p>
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setStatusConfirmModal(null)}
                    className="outline-button"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForm((current) => ({ ...current, statusAkun: 'nonaktif' }))
                      setStatusConfirmModal(null)
                    }}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Nonaktifkan Akun
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </form>
  )
}

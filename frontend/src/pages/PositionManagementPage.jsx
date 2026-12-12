import { useNotification } from '../context/NotificationContext'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createPosition,
  createTupoksi,
  createUnit,
  getPositions,
  getUnits,
  setPositionActive,
  setTupoksiActive,
  setUnitActive,
  updatePosition,
  updateTupoksi,
  updateUnit,
} from '../services/managementApi'
import { downloadTupoksiPdf } from '../services/hierarchyApi'
import './organization.css'

const tabs = ['Unit Kerja', 'Jabatan', 'Tupoksi']
const positionParents = {
  Dekan: [],
  'Wakil Dekan I': ['Dekan'],
  'Wakil Dekan II': ['Dekan'],
  'Kepala Departemen': ['Wakil Dekan I', 'Wakil Dekan II'],
  Dosen: ['Kepala Departemen'],
  'Kepala Kantor': ['Wakil Dekan I', 'Wakil Dekan II'],
  'Kasi Keuangan dan Aset': ['Kepala Kantor'],
  'Kasi Administrasi dan Umum': ['Kepala Kantor'],
  'Staf Keuangan dan Aset': ['Kasi Keuangan dan Aset'],
  'Staf Administrasi dan Umum': ['Kasi Administrasi dan Umum'],
  'Staf SDM': [],
}
const positionNameSuggestions = [
  ...Object.keys(positionParents),
  'Koordinator Laboratorium',
  'Koordinator Administrasi',
  'Staf Layanan Akademik',
]

function SidePanel({ title, onClose, children }) {
  return (
    <div className="org-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="org-modal organization-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="org-modal-heading">
          <h2>{title}</h2>
          <button type="button" className="outline-button" onClick={onClose}>Tutup</button>
        </div>
        {children}
      </section>
    </div>
  )
}

export default function PositionManagementPage({ actorId }) {
  const [tab, setTab] = useState(tabs[0])
  const [units, setUnits] = useState([])
  const [positions, setPositions] = useState([])
  const [selectedPositionId, setSelectedPositionId] = useState(null)
  const [drawer, setDrawer] = useState('')
  const [editing, setEditing] = useState(null)
  const { showSuccess, showError, showConfirm } = useNotification()
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [unitForm, setUnitForm] = useState({ namaUnit: '' })
  const [positionForm, setPositionForm] = useState({
    namaJabatan: '', untukJenis: 'tendik', idJabatanAtasan: '',
  })
  const [newTupoksi, setNewTupoksi] = useState('')
  const [editingTupoksiId, setEditingTupoksiId] = useState(null)
  const [editingTupoksiText, setEditingTupoksiText] = useState('')
  const [downloadingPdfKey, setDownloadingPdfKey] = useState('')

  async function handleExportPdf(jabatanId = null, label = '') {
    const key = jabatanId ? `jab-${jabatanId}` : 'all'
    if (downloadingPdfKey) return
    setDownloadingPdfKey(key)
    try {
      const safeLabel = label ? label.replace(/[^a-zA-Z0-9]+/g, '_') : 'Semua_Jabatan'
      await downloadTupoksiPdf(actorId, jabatanId, `Tupoksi_FTI_Unand_${safeLabel}.pdf`)
      showSuccess('Dokumen PDF Tupoksi berhasil diunduh.')
    } catch (err) {
      showError(err.message || 'Gagal mengunduh PDF Tupoksi.')
    } finally {
      setDownloadingPdfKey('')
    }
  }

  const loadData = useCallback(async () => {
    const [unitPayload, positionPayload] = await Promise.all([getUnits(), getPositions()])
    setUnits(unitPayload.units || [])
    const nextPositions = positionPayload.positions || []
    setPositions(nextPositions)
    const tendik = nextPositions.filter((position) => position.untuk_jenis === 'tendik')
    setSelectedPositionId((current) => (
      tendik.some((position) => position.id_jabatan === current) ? current : tendik[0]?.id_jabatan ?? null
    ))
  }, [])

  useEffect(() => {
    Promise.resolve().then(loadData).catch((error) => showError(error.message))
  }, [loadData])

  const selectedPosition = useMemo(
    () => positions.find((position) => position.untuk_jenis === 'tendik' && Number(position.id_jabatan) === Number(selectedPositionId)),
    [positions, selectedPositionId],
  )

  function openUnitForm(unit = null) {
    setFormError('')
    setEditing(unit)
    setUnitForm(unit ? { namaUnit: unit.nama_unit } : { namaUnit: '' })
    setDrawer('unit')
  }

  function openPositionForm(position = null) {
    setFormError('')
    setEditing(position)
    setPositionForm(position ? {
      namaJabatan: position.nama_jabatan,
      untukJenis: position.untuk_jenis,
      idJabatanAtasan: position.boleh_di_bawah?.[0]?.id_jabatan_atasan || '',
    } : { namaJabatan: '', untukJenis: 'tendik', idJabatanAtasan: '' })
    setDrawer('position')
  }

  async function submitUnit(event) {
    event.preventDefault()
    setFormError('')
    setBusy(true)
    try {
      const payload = {
        namaUnit: unitForm.namaUnit,
        idInduk: null,
      }
      if (editing) await updateUnit(editing.id_unit, payload, actorId)
      else await createUnit(payload, actorId)
      await loadData()
      setDrawer('')
      showSuccess(editing ? 'Unit kerja berhasil diperbarui.' : 'Unit kerja berhasil ditambahkan.')
    } catch (error) {
      setFormError(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function submitPosition(event) {
    event.preventDefault()
    setFormError('')
    setBusy(true)
    const parent = plausibleParents.find(
      (item) => Number(item.id_jabatan) === Number(positionForm.idJabatanAtasan),
    )
    const existingRules = editedPosition?.boleh_di_bawah ?? []
    const initialParentId = existingRules[0]?.id_jabatan_atasan ?? ''
    const supervisors = editing && String(positionForm.idJabatanAtasan) === String(initialParentId)
      && positionForm.untukJenis === editing.untuk_jenis
      ? existingRules.map((rule) => ({ idJabatan: rule.id_jabatan_atasan, wajibUnitSama: Boolean(rule.wajib_unit_sama) }))
      : parent ? [{
      idJabatan: Number(parent.id_jabatan),
      wajibUnitSama: parent.nama_jabatan === 'Kepala Departemen',
    }] : []
    try {
      const payload = {
        namaJabatan: positionForm.namaJabatan,
        untukJenis: positionForm.untukJenis,
        bolehDiBawah: supervisors,
      }
      const response = editing
        ? await updatePosition(editing.id_jabatan, payload, actorId)
        : await createPosition(payload, actorId)
      await loadData()
      if (response.position?.untuk_jenis === 'tendik') setSelectedPositionId(response.position.id_jabatan)
      setDrawer('')
      showSuccess(editing ? 'Jabatan berhasil diperbarui.' : 'Jabatan berhasil ditambahkan.')
    } catch (error) {
      setFormError(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function changeUnitStatus(unit) {
    const nextActive = !unit.aktif
    const prompt = nextActive
      ? `Aktifkan unit ${unit.nama_unit}?`
      : `${unit.nama_unit} akan disembunyikan dari pilihan unit baru. Akun atau unit anak yang masih aktif harus dipindahkan dulu. Lanjutkan?`
    const confirmed = await showConfirm(prompt, {
      title: nextActive ? 'Aktifkan Unit Kerja' : 'Nonaktifkan Unit Kerja',
      type: nextActive ? 'success' : 'warning',
      confirmText: nextActive ? 'Ya, Aktifkan' : 'Ya, Nonaktifkan',
      cancelText: 'Batal',
    })
    if (!confirmed) return
    try {
      await setUnitActive(unit.id_unit, nextActive, actorId)
      await loadData()
      showSuccess(nextActive ? `Unit ${unit.nama_unit} berhasil diaktifkan.` : `Unit ${unit.nama_unit} berhasil dinonaktifkan.`)
    } catch (error) {
      showError(error.message)
    }
  }

  async function changePositionStatus(position) {
    const nextActive = !position.aktif
    const confirmed = await showConfirm(
      nextActive
        ? `Aktifkan jabatan ${position.nama_jabatan}?`
        : `Jabatan ${position.nama_jabatan} akan disembunyikan dari pilihan akun baru. Akun yang sudah ada tidak berubah. Lanjutkan?`,
      {
        title: nextActive ? 'Aktifkan Jabatan' : 'Nonaktifkan Jabatan',
        type: nextActive ? 'success' : 'warning',
        confirmText: nextActive ? 'Ya, Aktifkan' : 'Ya, Nonaktifkan',
        cancelText: 'Batal',
      },
    )
    if (!confirmed) return
    try {
      await setPositionActive(position.id_jabatan, nextActive, actorId)
      await loadData()
      showSuccess(nextActive ? `Jabatan ${position.nama_jabatan} berhasil diaktifkan.` : `Jabatan ${position.nama_jabatan} berhasil dinonaktifkan.`)
    } catch (error) {
      showError(error.message)
    }
  }

  async function addTupoksi(event) {
    event.preventDefault()
    if (!selectedPosition || !newTupoksi.trim()) return
    try {
      await createTupoksi(selectedPosition.id_jabatan, newTupoksi, actorId)
      setNewTupoksi('')
      await loadData()
    } catch (error) {
      showError(error.message)
    }
  }

  async function saveTupoksi(id) {
    try {
      await updateTupoksi(id, editingTupoksiText, actorId)
      setEditingTupoksiId(null)
      await loadData()
    } catch (error) {
      showError(error.message)
    }
  }

  async function toggleTupoksi(item) {
    if (item.aktif && item.jumlah_logbook) {
      const confirmed = await showConfirm(
        `Butir ini dipakai di ${item.jumlah_logbook} logbook. Logbook lama tetap utuh, dan tupoksi tidak muncul untuk logbook baru. Nonaktifkan?`,
        {
          title: 'Nonaktifkan Tupoksi',
          type: 'warning',
          confirmText: 'Ya, Nonaktifkan',
          cancelText: 'Batal',
        },
      )
      if (!confirmed) return
    }
    try {
      await setTupoksiActive(item.id_tupoksi, !item.aktif, actorId)
      await loadData()
    } catch (error) {
      showError(error.message)
    }
  }

  const editedPosition = drawer === 'position' ? editing : null
  const positionName = positionForm.namaJabatan.trim().toLowerCase()
  const presetName = Object.keys(positionParents).find((name) => name.toLowerCase() === positionName)
  const expectedParentNames = presetName ? positionParents[presetName] : null
  const plausibleParents = positions.filter((position) => {
    if (!position.aktif || position.id_jabatan === editedPosition?.id_jabatan) return false
    if (editedPosition?.untuk_jenis === positionForm.untukJenis &&
      editedPosition.boleh_di_bawah?.some((parent) => parent.id_jabatan_atasan === position.id_jabatan)) return true
    if (expectedParentNames) return expectedParentNames.includes(position.nama_jabatan)
    return positionForm.untukJenis === 'dosen'
      ? position.nama_jabatan === 'Kepala Departemen'
      : position.nama_jabatan !== 'Kepala Departemen'
  })
  const duplicatePositionName = positions.some((position) => (
    position.id_jabatan !== editedPosition?.id_jabatan && position.nama_jabatan.toLowerCase() === positionName
  ))

  return (
    <section className="page-section organization-page">
      <div className="page-heading" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <h1>Jabatan, Unit Kerja &amp; Tupoksi</h1>
        <button
          type="button"
          className="outline-button"
          disabled={Boolean(downloadingPdfKey)}
          onClick={() => handleExportPdf(null, 'Semua_Jabatan')}
        >
          {downloadingPdfKey === 'all' ? 'Menyiapkan PDF...' : '📄 Unduh Semua Tupoksi (PDF)'}
        </button>
      </div>


      <div className="org-tabs" role="tablist" aria-label="Pengelolaan organisasi">
        {tabs.map((item) => (
          <button
            type="button"
            role="tab"
            aria-selected={tab === item}
            className={tab === item ? 'active' : ''}
            key={item}
            onClick={() => setTab(item)}
          >{item}</button>
        ))}
      </div>

      {tab === 'Unit Kerja' && (
        <div className="data-panel">
          <div className="org-panel-heading">
            <h2>Unit Kerja</h2>
            <button type="button" className="primary-button" onClick={() => openUnitForm()}>+ Tambah Unit</button>
          </div>
          <div className="table-scroll org-unit-table" tabIndex={0} role="region" aria-label="Tabel unit kerja">
            <table>
              <thead><tr><th>Nama unit</th><th>Akun aktif</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>
                {units.map((unit) => (
                  <tr key={unit.id_unit}>
                    <td>
                      <strong>{unit.nama_unit}</strong>
                    </td>
                    <td>{unit.akun_aktif}</td>
                    <td><span className={`status-pill ${unit.aktif ? '' : 'danger'}`}>{unit.aktif ? 'Aktif' : 'Nonaktif'}</span></td>
                    <td className="table-actions">
                      <button type="button" className="table-action" onClick={() => openUnitForm(unit)}>Ubah</button>
                      <button
                        type="button"
                        className="table-action danger"
                        title={unit.akun_aktif ? 'Pindahkan akun aktif terlebih dahulu' : ''}
                        disabled={Boolean(unit.aktif && (unit.akun_aktif > 0 || unit.anak_aktif > 0))}
                        onClick={() => changeUnitStatus(unit)}
                      >{unit.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button>
                    </td>
                  </tr>
                ))}
                {!units.length && <tr><td className="table-empty" colSpan="4">Belum ada unit kerja. Tambahkan unit kerja terlebih dahulu.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'Jabatan' && (
        <div className="data-panel">
          <div className="org-panel-heading">
            <h2>Jabatan</h2>
            <button type="button" className="primary-button" onClick={() => openPositionForm()}>+ Tambah Jabatan</button>
          </div>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Tabel jabatan">
            <table>
              <thead><tr><th>Nama jabatan</th><th>Jenis pegawai</th><th>Atasan langsung</th><th>Akun aktif</th><th>Aksi</th></tr></thead>
              <tbody>
                {positions.map((position) => (
                  <tr key={position.id_jabatan}>
                    <td><strong>{position.nama_jabatan}</strong></td>
                    <td><span className={`org-type ${position.untuk_jenis}`}>{position.untuk_jenis === 'dosen' ? 'Dosen' : 'Tendik'}</span></td>
                    <td>{position.boleh_di_bawah.length
                      ? <span className="org-parent-tag">{position.boleh_di_bawah[0].nama_jabatan_atasan}</span>
                      : <small>—</small>}</td>
                    <td>{position.akun_aktif}</td>
                    <td className="table-actions">
                      <button
                        type="button"
                        className="table-action"
                        disabled={Boolean(downloadingPdfKey)}
                        onClick={() => handleExportPdf(position.id_jabatan, position.nama_jabatan)}
                      >
                        {downloadingPdfKey === `jab-${position.id_jabatan}` ? 'Mengunduh...' : 'Unduh PDF'}
                      </button>
                      <button type="button" className="table-action" onClick={() => openPositionForm(position)}>Ubah</button>
                      <details className="org-actions-menu">
                        <summary aria-label={`Menu aksi ${position.nama_jabatan}`} title="Aksi lainnya">⋯</summary>
                        <div className="org-actions-menu-content">
                          <button
                            type="button"
                            className={position.aktif ? 'danger' : ''}
                            title={position.akun_aktif ? 'Pindahkan akun aktif terlebih dahulu' : ''}
                            disabled={Boolean(position.aktif && position.akun_aktif > 0)}
                            onClick={(event) => {
                              event.currentTarget.closest('details').open = false
                              changePositionStatus(position)
                            }}
                          >{position.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button>
                        </div>
                      </details>
                    </td>
                  </tr>
                ))}
                {!positions.length && <tr><td className="table-empty" colSpan="5">Belum ada jabatan. Tambahkan jabatan setelah memeriksa unit kerja.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'Tupoksi' && (
        <div className="data-panel org-tupoksi-layout">
          <aside className="org-position-list">
            <h2>Jabatan</h2>
            {positions.filter((position) => position.untuk_jenis === 'tendik').map((position) => (
              <button
                type="button"
                key={position.id_jabatan}
                className={Number(selectedPositionId) === Number(position.id_jabatan) ? 'selected' : ''}
                onClick={() => setSelectedPositionId(position.id_jabatan)}
              >
                <span>{position.nama_jabatan}{!position.aktif && <small>Nonaktif</small>}</span>
                <b>{position.tupoksi.length}</b>
              </button>
            ))}
          </aside>
          <div className="org-tupoksi-list">
            <div className="org-panel-heading">
              <h2>{selectedPosition?.nama_jabatan || 'Pilih Jabatan'}</h2>
            </div>
            {selectedPosition?.tupoksi.length ? selectedPosition.tupoksi.map((item) => (
              <div className={`org-tupoksi-row ${item.aktif ? '' : 'inactive'}`} key={item.id_tupoksi}>
                {editingTupoksiId === item.id_tupoksi
                  ? <input value={editingTupoksiText} onChange={(event) => setEditingTupoksiText(event.target.value)} aria-label="Uraian tupoksi" />
                  : <div className="org-tupoksi-copy"><span>{item.uraian_tupoksi}</span><small>{item.jumlah_logbook ? `Dipakai di ${item.jumlah_logbook} logbook` : item.aktif ? 'Belum digunakan logbook' : 'Nonaktif'}</small></div>}
                <div className="org-tupoksi-actions">
                  {editingTupoksiId === item.id_tupoksi
                    ? <><button type="button" className="table-action" onClick={() => saveTupoksi(item.id_tupoksi)}>Simpan</button><button type="button" className="table-action" onClick={() => setEditingTupoksiId(null)}>Batal</button></>
                    : <button type="button" className="table-action" onClick={() => { setEditingTupoksiId(item.id_tupoksi); setEditingTupoksiText(item.uraian_tupoksi) }}>Ubah</button>}
                  <label className="org-switch" title={item.aktif ? 'Nonaktifkan tupoksi' : 'Aktifkan tupoksi'}>
                    <input type="checkbox" checked={Boolean(item.aktif)} onChange={() => toggleTupoksi(item)} />
                    <span />
                  </label>
                </div>
              </div>
            )) : <div className="org-empty">{selectedPosition
              ? 'Belum ada tupoksi untuk jabatan ini. Tambahkan butir tugas pertama.'
              : 'Pilih jabatan Tendik untuk mengelola tupoksi.'}</div>}
            <form className="org-add-tupoksi" onSubmit={addTupoksi}>
              <input value={newTupoksi} onChange={(event) => setNewTupoksi(event.target.value)} placeholder="Tambah butir tugas" aria-label="Tambah butir tugas" disabled={!selectedPosition?.aktif} />
              <button type="submit" className="primary-button" disabled={!selectedPosition?.aktif || !newTupoksi.trim()}>Tambah</button>
            </form>
          </div>
        </div>
      )}

      {drawer === 'unit' && (
        <SidePanel title={editing ? 'Ubah unit kerja' : 'Tambah unit kerja'} onClose={() => setDrawer('')}>
          <form className="management-form" onSubmit={submitUnit}>
            {formError && <p className="org-form-error" role="alert">{formError}</p>}
            <label>Nama unit<input value={unitForm.namaUnit} onChange={(event) => setUnitForm({ namaUnit: event.target.value })} required /></label>
            <div className="form-actions"><button type="button" className="outline-button" onClick={() => setDrawer('')}>Batal</button><button className="primary-button" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan unit'}</button></div>
          </form>
        </SidePanel>
      )}

      {drawer === 'position' && (
        <SidePanel title={editing ? 'Ubah jabatan' : 'Tambah jabatan'} onClose={() => setDrawer('')}>
          <form className="management-form" onSubmit={submitPosition}>
            {formError && <p className="org-form-error" role="alert">{formError}</p>}
            <label>Nama jabatan
              <input list="position-name-suggestions" value={positionForm.namaJabatan} onChange={(event) => {
                setPositionForm({ ...positionForm, namaJabatan: event.target.value })
              }} required />
              <datalist id="position-name-suggestions">
                {positionNameSuggestions.filter((name) => !positions.some((position) => (
                  position.id_jabatan !== editedPosition?.id_jabatan && position.nama_jabatan.toLowerCase() === name.toLowerCase()
                ))).map((name) => <option key={name} value={name} />)}
              </datalist>
              <small className="form-hint">{duplicatePositionName ? 'Nama jabatan sudah digunakan.' : 'Pilih saran atau ketik nama jabatan baru.'}</small>
            </label>
            <fieldset className="org-choice-field">
              <legend>Jenis pegawai</legend>
              <div className="org-choice-cards">
                {[
                  ['dosen', 'Dosen', 'Jabatan untuk tenaga pendidik.'],
                  ['tendik', 'Tendik', 'Jabatan untuk tenaga kependidikan.'],
                ].map(([value, title, description]) => (
                  <label className={positionForm.untukJenis === value ? 'selected' : ''} key={value}>
                    <input type="radio" name="untukJenis" value={value} checked={positionForm.untukJenis === value} onChange={() => setPositionForm({ ...positionForm, untukJenis: value, idJabatanAtasan: '' })} />
                    <strong>{title}</strong><small>{description}</small>
                  </label>
                ))}
              </div>
            </fieldset>
            <label>Atasan langsung
              <select value={plausibleParents.some((parent) => String(parent.id_jabatan) === String(positionForm.idJabatanAtasan))
                ? positionForm.idJabatanAtasan : ''} onChange={(event) => setPositionForm({ ...positionForm, idJabatanAtasan: event.target.value })}>
                <option value="">Tidak ada (jabatan tertinggi)</option>
                {plausibleParents.map((parent) => <option key={parent.id_jabatan} value={parent.id_jabatan}>{parent.nama_jabatan}</option>)}
              </select>
              <small className="form-hint">Atasan menentukan jalur supervisi. Hak akses akun mengikuti nama dan jenis jabatan pegawainya.</small>
            </label>
            <div className="form-actions"><button type="button" className="outline-button" onClick={() => setDrawer('')}>Batal</button><button className="primary-button" disabled={busy || duplicatePositionName}>{busy ? 'Menyimpan...' : 'Simpan jabatan'}</button></div>
          </form>
        </SidePanel>
      )}
    </section>
  )
}

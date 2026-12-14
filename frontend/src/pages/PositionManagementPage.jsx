import { useNotification } from '../context/NotificationContext'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createPosition,
  createTupoksi,
  createUnit,
  downloadTupoksiImportTemplate,
  getPositions,
  getUnits,
  importTupoksiFile,
  setPositionActive,
  setTupoksiActive,
  setUnitActive,
  updatePosition,
  updateTupoksi,
  updateUnit,
} from '../services/managementApi'
import './organization.css'

const tabs = ['Unit Kerja', 'Jabatan', 'Tupoksi']
const positionParents = {
  Dekan: [],
  'Wakil Dekan I': ['Dekan'],
  'Wakil Dekan II': ['Dekan'],
  'Kepala Departemen': ['Wakil Dekan I', 'Wakil Dekan II'],
  Dosen: ['Kepala Departemen'],
  'Kepala Kantor': ['Dekan', 'Wakil Dekan I', 'Wakil Dekan II'],
  'Kepala Kantor Sekretariat': ['Dekan', 'Wakil Dekan I', 'Wakil Dekan II'],
  'Kasi Keuangan dan Aset': ['Kepala Kantor Sekretariat', 'Kepala Kantor'],
  'Kasi Administrasi dan Umum': ['Kepala Kantor Sekretariat', 'Kepala Kantor'],
  'Staf Keuangan dan Aset': ['Kasi Keuangan dan Aset'],
  'Staf Administrasi dan Umum': ['Kasi Administrasi dan Umum'],
  'Staf Kepegawaian': [],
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
  const { showSuccess, showError } = useNotification()
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [unitForm, setUnitForm] = useState({ namaUnit: '' })
  const [positionForm, setPositionForm] = useState({
    namaJabatan: '', untukJenis: 'tendik', idJabatanAtasan: '',
  })
  const [newTupoksi, setNewTupoksi] = useState('')
  const [editingTupoksiId, setEditingTupoksiId] = useState(null)
  const [editingTupoksiText, setEditingTupoksiText] = useState('')
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [importFile, setImportFile] = useState(null)
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState(null)
  const [importError, setImportError] = useState('')
  const [statusModal, setStatusModal] = useState(null)
  const [statusBusy, setStatusBusy] = useState(false)
  const [positionSearch, setPositionSearch] = useState('')
  const [tupoksiPositionSearch, setTupoksiPositionSearch] = useState('')

  async function handleDownloadTemplate() {
    try {
      await downloadTupoksiImportTemplate(actorId)
      showSuccess('Template import Tupoksi (.xlsx) berhasil diunduh.')
    } catch (err) {
      showError(err.message || 'Gagal mengunduh template.')
    }
  }

  async function handleSubmitImport(event) {
    event.preventDefault()
    setImportError('')
    setImportResult(null)
    if (!importFile) {
      setImportError('Pilih file Excel (.xlsx / .xls) atau CSV (.csv) terlebih dahulu.')
      return
    }
    setImporting(true)
    try {
      const res = await importTupoksiFile(importFile, selectedPosition?.id_jabatan || null, actorId)
      setImportResult(res.summary || null)
      showSuccess(res.message || 'Import Tupoksi berhasil.')
      setImportFile(null)
      await loadData()
    } catch (err) {
      setImportError(err.message || 'Gagal memproses file Tupoksi.')
    } finally {
      setImporting(false)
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

  const filteredPositions = useMemo(() => {
    const query = positionSearch.trim().toLowerCase()
    if (!query) return positions
    return positions.filter((position) =>
      position.nama_jabatan.toLowerCase().includes(query)
    )
  }, [positions, positionSearch])

  const filteredTendikPositions = useMemo(() => {
    const query = tupoksiPositionSearch.trim().toLowerCase()
    return positions.filter((position) => {
      if (position.untuk_jenis !== 'tendik') return false
      if (!query) return true
      return position.nama_jabatan.toLowerCase().includes(query)
    })
  }, [positions, tupoksiPositionSearch])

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

  function changeUnitStatus(unit) {
    const nextActive = !unit.aktif
    const activeAccounts = Number(unit.akun_aktif || 0)
    const activeChildren = Number(unit.anak_aktif || 0)
    if (!nextActive && (activeAccounts > 0 || activeChildren > 0)) {
      const reasons = []
      if (activeAccounts > 0) reasons.push(`${activeAccounts} akun aktif`)
      if (activeChildren > 0) reasons.push(`${activeChildren} sub-unit aktif`)
      setStatusModal({
        mode: 'blocked',
        kind: 'Unit Kerja',
        name: unit.nama_unit,
        subtitle: 'Unit Kerja',
        reasonsText: reasons.join(' dan '),
      })
      return
    }
    setStatusModal({
      mode: 'confirm',
      kind: 'Unit Kerja',
      name: unit.nama_unit,
      subtitle: 'Unit Kerja',
      nextActive,
      onConfirm: async () => {
        await setUnitActive(unit.id_unit, nextActive, actorId)
        await loadData()
        showSuccess(`Unit kerja ${unit.nama_unit} berhasil ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`)
      },
    })
  }

  function changePositionStatus(position) {
    const nextActive = !position.aktif
    const activeAccounts = Number(position.akun_aktif || 0)
    const subtitle = position.untuk_jenis === 'dosen' ? 'Jabatan Dosen' : 'Jabatan Tendik'
    if (!nextActive && activeAccounts > 0) {
      setStatusModal({
        mode: 'blocked',
        kind: 'Jabatan',
        name: position.nama_jabatan,
        subtitle,
        reasonsText: `${activeAccounts} akun aktif`,
      })
      return
    }
    setStatusModal({
      mode: 'confirm',
      kind: 'Jabatan',
      name: position.nama_jabatan,
      subtitle,
      nextActive,
      onConfirm: async () => {
        await setPositionActive(position.id_jabatan, nextActive, actorId)
        await loadData()
        showSuccess(`Jabatan ${position.nama_jabatan} berhasil ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`)
      },
    })
  }

  async function executeStatusConfirm() {
    if (!statusModal?.onConfirm) return
    setStatusBusy(true)
    try {
      await statusModal.onConfirm()
      setStatusModal(null)
    } catch (error) {
      setStatusModal(null)
      showError(error.message)
    } finally {
      setStatusBusy(false)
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

  function toggleTupoksi(item) {
    const nextActive = !item.aktif
    setStatusModal({
      mode: 'confirm',
      kind: 'Tupoksi',
      name: item.uraian_tupoksi,
      subtitle: selectedPosition?.nama_jabatan ? `Jabatan: ${selectedPosition.nama_jabatan}` : 'Butir Tupoksi',
      nextActive,
      customNote: !nextActive
        ? (item.jumlah_logbook
          ? `Butir ini dipakai di ${item.jumlah_logbook} logbook. Logbook lama tetap utuh, dan tupoksi tidak akan muncul untuk logbook baru.`
          : 'Butir tupoksi yang dinonaktifkan tidak akan muncul pada logbook baru. Riwayat data sebelumnya tetap tersimpan.')
        : '',
      onConfirm: async () => {
        await setTupoksiActive(item.id_tupoksi, nextActive, actorId)
        await loadData()
        showSuccess(`Butir tupoksi berhasil ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`)
      },
    })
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
      <div className="page-heading">
        <h1>Jabatan, Unit Kerja &amp; Tupoksi</h1>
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
          <div className="org-filter-bar">
            <input
              type="search"
              value={positionSearch}
              onChange={(event) => setPositionSearch(event.target.value)}
              aria-label="Cari nama jabatan"
              placeholder="Cari nama jabatan..."
            />
          </div>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Tabel jabatan">
            <table>
              <thead><tr><th>Nama jabatan</th><th>Jenis pegawai</th><th>Atasan langsung</th><th>Akun aktif</th><th>Aksi</th></tr></thead>
              <tbody>
                {filteredPositions.map((position) => (
                  <tr key={position.id_jabatan}>
                    <td><strong>{position.nama_jabatan}</strong></td>
                    <td><span className={`org-type ${position.untuk_jenis}`}>{position.untuk_jenis === 'dosen' ? 'Dosen' : 'Tendik'}</span></td>
                    <td>{position.boleh_di_bawah.length
                      ? <span className="org-parent-tag">{position.boleh_di_bawah[0].nama_jabatan_atasan}</span>
                      : <small>—</small>}</td>
                    <td>{position.akun_aktif}</td>
                    <td className="table-actions">
                      <button type="button" className="table-action" onClick={() => openPositionForm(position)}>Ubah</button>
                      <details className="org-actions-menu">
                        <summary aria-label={`Menu aksi ${position.nama_jabatan}`} title="Aksi lainnya">⋯</summary>
                        <div className="org-actions-menu-content">
                          <button
                            type="button"
                            className={position.aktif ? 'danger' : ''}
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
                {!filteredPositions.length && (
                  <tr>
                    <td className="table-empty" colSpan="5">
                      {!positions.length
                        ? 'Belum ada jabatan. Tambahkan jabatan setelah memeriksa unit kerja.'
                        : 'Tidak ada jabatan yang cocok dengan pencarian.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'Tupoksi' && (
        <div className="data-panel org-tupoksi-layout">
          <aside className="org-position-list">
            <h2>Jabatan</h2>
            <div className="org-position-search">
              <input
                type="search"
                value={tupoksiPositionSearch}
                onChange={(event) => setTupoksiPositionSearch(event.target.value)}
                aria-label="Cari jabatan tendik"
                placeholder="Cari jabatan..."
              />
            </div>
            {filteredTendikPositions.map((position) => (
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
            {!filteredTendikPositions.length && (
              <p className="org-position-empty">Jabatan tidak ditemukan.</p>
            )}
          </aside>
          <div className="org-tupoksi-list">
            <div className="org-panel-heading">
              <h2>{selectedPosition?.nama_jabatan || 'Pilih Jabatan'}</h2>
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setImportError('')
                  setImportResult(null)
                  setImportFile(null)
                  setImportModalOpen(true)
                }}
              >
                Import Tupoksi
              </button>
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

      {/* Modal Import Tupoksi (Khusus Excel / CSV) */}
      {importModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => !importing && setImportModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white rounded-2xl w-full max-w-lg shadow-xl border border-slate-200 overflow-hidden my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-[#0F5132] text-white">
              <h3 className="font-bold text-base">Import Tupoksi</h3>
              <p className="text-xs text-emerald-100 mt-0.5">
                Jabatan tujuan: <strong>{selectedPosition?.nama_jabatan || 'Pilih jabatan Tendik'}</strong>
              </p>
            </div>

            <form onSubmit={handleSubmitImport} className="p-6 space-y-4 text-xs">
              {importError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                  {importError}
                </div>
              )}

              {importResult && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="font-bold text-slate-900">Ringkasan Hasil Import:</div>
                  <div className="flex flex-wrap gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                      {importResult.inserted} Ditambahkan
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                      {importResult.skipped} Duplikat / Kosong Dilewati
                    </span>
                    {importResult.errors?.length > 0 && (
                      <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold">
                        {importResult.errors.length} Gagal
                      </span>
                    )}
                  </div>
                  {importResult.errors?.length > 0 && (
                    <ul className="list-disc pl-4 text-[11px] text-rose-700 max-h-24 overflow-y-auto pt-1">
                      {importResult.errors.map((errMsg, idx) => (
                        <li key={idx}>{errMsg}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-slate-700 space-y-1">
                <div className="font-bold text-[#0F5132]">Ketentuan Format File Excel</div>
                <p className="text-[11.5px] leading-relaxed">
                  Gunakan berkas <strong>Excel (.xlsx / .xls)</strong> atau <strong>.csv</strong> dengan dua kolom:{' '}
                  <strong>Nama Jabatan</strong> <em>(opsional — jika kosong otomatis masuk ke jabatan yang dipilih)</em> dan{' '}
                  <strong>Uraian Tupoksi</strong>.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block font-bold text-slate-800">Pilih File Excel (.xlsx / .csv) *</label>
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="text-[11px] font-semibold text-[#0F5132] hover:underline cursor-pointer"
                  >
                    Unduh Template Excel
                  </button>
                </div>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                  onChange={(e) => {
                    setImportError('')
                    setImportResult(null)
                    setImportFile(e.target.files?.[0] || null)
                  }}
                  className="w-full p-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-emerald-50 file:text-[#0F5132] hover:file:bg-emerald-100 cursor-pointer"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => setImportModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-semibold cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={importing || !importFile}
                  className="px-5 py-2 rounded-xl bg-[#0F5132] hover:bg-[#14532D] text-white font-bold disabled:opacity-50 cursor-pointer"
                >
                  {importing ? 'Mengimpor...' : 'Proses Import'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pop-up Peringatan Blokir Nonaktif & Konfirmasi Status (Unit Kerja, Jabatan, Tupoksi) */}
      {statusModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => !statusBusy && setStatusModal(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {statusModal.mode === 'blocked' ? (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  Tidak Dapat Menonaktifkan {statusModal.kind}
                </h3>
                {statusModal.name && (
                  <div className="rounded-xl bg-slate-50 px-3.5 py-2.5">
                    <p className="text-sm font-semibold text-slate-900 break-words">{statusModal.name}</p>
                    {statusModal.subtitle && <p className="text-xs text-slate-600">{statusModal.subtitle}</p>}
                  </div>
                )}
                <p className="text-sm text-slate-600 leading-relaxed">
                  {statusModal.kind} ini masih memiliki{' '}
                  <strong className="text-rose-700">{statusModal.reasonsText}</strong>. Pindahkan atau nonaktifkan akun terkait terlebih dahulu.
                </p>
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => setStatusModal(null)}
                    className="primary-button"
                  >
                    Mengerti
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-base font-bold text-slate-900">
                  {statusModal.nextActive ? `Aktifkan ${statusModal.kind}` : `Nonaktifkan ${statusModal.kind}`}
                </h3>
                {statusModal.name && (
                  <div className="rounded-xl bg-slate-50 px-3.5 py-2.5">
                    <p className="text-sm font-semibold text-slate-900 break-words">{statusModal.name}</p>
                    {statusModal.subtitle && <p className="text-xs text-slate-600">{statusModal.subtitle}</p>}
                  </div>
                )}
                <p className="text-sm text-slate-600 leading-relaxed">
                  {statusModal.nextActive
                    ? `${statusModal.kind} yang diaktifkan kembali dapat dipilih dan digunakan seperti biasa.`
                    : statusModal.customNote || `${statusModal.kind} yang dinonaktifkan tidak akan muncul pada pilihan baru. Riwayat data sebelumnya tetap tersimpan.`}
                </p>
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={statusBusy}
                    onClick={() => setStatusModal(null)}
                    className="outline-button"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={statusBusy}
                    onClick={executeStatusConfirm}
                    className={
                      statusModal.nextActive
                        ? 'primary-button'
                        : 'px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer'
                    }
                  >
                    {statusBusy
                      ? 'Memproses...'
                      : statusModal.nextActive
                        ? `Aktifkan ${statusModal.kind}`
                        : `Nonaktifkan ${statusModal.kind}`}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

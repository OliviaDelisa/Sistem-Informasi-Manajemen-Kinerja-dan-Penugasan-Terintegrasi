import { useNotification } from '../context/NotificationContext'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createKepanitiaan,
  deletePengajuanSk,
  fetchBerkasBlob,
  fetchCalonAnggota,
  fetchKepanitiaanDetail,
  fetchKepanitiaanList,
  fetchPengajuanSkFileBlob,
  fetchPengajuanSkList,
  fileToBase64,
  tambahAnggotaKepanitiaan,
} from '../services/kepanitiaanApi'
import { getRoleDefinition } from '../components/roleConfig'
import PantauTugasKepanitiaan from '../components/PantauTugasKepanitiaan'
import BuatPengajuanSkModal from '../components/BuatPengajuanSkModal'
import ProsesSkSplitModal from '../components/ProsesSkSplitModal'
import TendikCascadeSelect from '../components/TendikCascadeSelect'
import KepanitiaanSaya from './KepanitiaanSaya'

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const PERAN_LIST = ['Ketua', 'Wakil Ketua', 'Sekretaris', 'Bendahara', 'Anggota']
const STATUS_STYLE = {
  'Akan Datang': 'bg-blue-50 text-blue-700 border-blue-200',
  Berlangsung: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Melewati Jadwal': 'bg-amber-50 text-amber-700 border-amber-200',
  Selesai: 'bg-gray-100 text-gray-600 border-gray-200',
}
const RESPONS_STYLE = {
  menunggu: 'bg-amber-50 text-amber-700 border-amber-200',
  diterima: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ditolak: 'bg-red-50 text-red-700 border-red-200',
}
const RESPONS_LABEL = { menunggu: 'Menunggu', diterima: 'Diterima', ditolak: 'Ditolak' }
const MAX_BERKAS = 5 * 1024 * 1024

function todayString() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function formatDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '')
  return m ? `${m[3]} ${BULAN[Number(m[2]) - 1]} ${m[1]}` : '—'
}

function getStatus(item, today) {
  if (item.statusKepanitiaan === 'selesai') return 'Selesai'
  if (today < item.periodeMulai) return 'Akan Datang'
  if (today > item.periodeSelesai) return 'Melewati Jadwal'
  return 'Berlangsung'
}

function Badge({ className, children }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${className}`}>
      {children}
    </span>
  )
}

function Info({ label, value }) {
  return (
    <div className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2">
      <div className="text-[10px] font-bold uppercase text-gray-400">{label}</div>
      <div className="font-semibold text-gray-800 mt-0.5">{value}</div>
    </div>
  )
}

function TambahKepanitiaanModal({ userId, onClose, onSaved }) {
  const [candidates, setCandidates] = useState([])
  const [loadingCandidates, setLoadingCandidates] = useState(true)
  const [form, setForm] = useState({ namaKegiatan: '', periodeMulai: '', periodeSelesai: '', dasarPenugasan: '' })
  const [berkas, setBerkas] = useState(null)
  const [isDragging, setIsDragging] = useState(false)
  const [members, setMembers] = useState([])
  const [pickId, setPickId] = useState('')
  const [pickUser, setPickUser] = useState(null)
  const [pickKasiId, setPickKasiId] = useState(null)
  const [pickPeran, setPickPeran] = useState('Anggota')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const minStartDate = useMemo(todayString, [])

  useEffect(() => {
    let active = true
    fetchCalonAnggota(userId)
      .then((res) => { if (active) setCandidates(res.data || []) })
      .catch((err) => { if (active) setError(err.message) })
      .finally(() => { if (active) setLoadingCandidates(false) })
    return () => { active = false }
  }, [userId])

  const nonTendikCandidates = useMemo(
    () => candidates.filter((c) => String(c.role || '').toLowerCase() !== 'tendik'),
    [candidates]
  )
  const excludedMemberIds = useMemo(() => members.map((m) => m.idPengguna), [members])
  const peranOptions = PERAN_LIST.filter((p) => p === 'Anggota' || !members.some((member) => member.peran === p))
  const setField = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }))

  function addMember() {
    const candidate = pickUser || candidates.find((c) => String(c.id) === String(pickId))
    if (!candidate) { setError('Pilih anggota terlebih dahulu.'); return }
    setError('')
    setMembers((list) => [
      ...list,
      {
        idPengguna: Number(candidate.id),
        nama: candidate.nama,
        jabatan: candidate.jabatan,
        peran: pickPeran,
        ...(pickKasiId ? { kasiId: Number(pickKasiId) } : {}),
      },
    ])
    setPickId('')
    setPickUser(null)
    setPickPeran('Anggota')
  }

  function selectBerkas(file) {
    if (!file) return
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
    if (!isPdf) { setError('Dokumen draf/SK harus berformat PDF.'); return }
    if (file.size > MAX_BERKAS) { setError('Ukuran dokumen maksimal 5 MB.'); return }
    setError('')
    setBerkas(file)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    if (!members.length) { setError('Tambahkan minimal satu anggota kepanitiaan.'); return }
    if (members.filter((m) => m.peran === 'Ketua').length !== 1) {
      setError('Kepanitiaan harus memiliki tepat satu Ketua.')
      return
    }
    // FR-02 (#26): Wakil Ketua, Sekretaris, dan Bendahara bersifat opsional (tidak wajib diisi)
    if (!members.some((member) => member.peran === 'Anggota')) { setError('Tambahkan minimal satu Anggota.'); return }
    // FR-01 (#23): Tanggal mulai tidak boleh sebelum hari ini (tanggal lokal)
    if (form.periodeMulai < minStartDate) {
      setError('Tanggal mulai kepanitiaan tidak boleh sebelum tanggal hari ini.')
      return
    }
    if (form.periodeSelesai < form.periodeMulai) {
      setError('Periode selesai tidak boleh lebih awal dari periode mulai.')
      return
    }
    setSaving(true)
    try {
      await createKepanitiaan({
        idPengguna: userId,
        ...form,
        anggota: members.map(({ idPengguna, peran, kasiId }) => ({
          idPengguna,
          peran,
          ...(kasiId ? { kasiId } : {}),
        })),
        ...(berkas ? { berkasNama: berkas.name, berkasDataBase64: await fileToBase64(berkas) } : {}),
      })
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const inputClass = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-xs'

  return (
    <div className="work-modal fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-2 sm:p-4">
      <form onSubmit={handleSubmit} className="bg-white rounded-2xl w-full max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-6 py-4 bg-[#0F5132] text-white flex items-center justify-between">
          <h3 className="font-bold text-base">Tambah Kepanitiaan</h3>
          <button type="button" onClick={onClose} className="text-xl font-bold px-1" aria-label="Tutup">×</button>
        </div>
        <div className="p-3 sm:p-6 space-y-4 max-h-[75dvh] min-h-0 overflow-y-auto text-xs">
          {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700">{error}</div>}
          <div>
            <label className="block font-bold text-gray-700 mb-1">Nama Kepanitiaan *</label>
            <input required maxLength={200} value={form.namaKegiatan} onChange={setField('namaKegiatan')} className={inputClass} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">Periode Mulai *</label>
              <input type="date" required min={minStartDate} value={form.periodeMulai} onChange={setField('periodeMulai')} className={inputClass} />
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Periode Selesai *</label>
              <input type="date" required min={form.periodeMulai || minStartDate} value={form.periodeSelesai} onChange={setField('periodeSelesai')} className={inputClass} />
            </div>
          </div>
          <div>
            <label className="block font-bold text-gray-700 mb-1">Dasar Penugasan / Nomor SK (opsional)</label>
            <input maxLength={200} value={form.dasarPenugasan} onChange={setField('dasarPenugasan')} className={inputClass} />
          </div>
          <div>
            <div className="block font-bold text-gray-700 mb-1">Dokumen Draf / SK Penugasan <span className="font-normal text-gray-500">(opsional)</span></div>
            <input
              id="kepanitiaan-berkas"
              type="file"
              accept=".pdf,application/pdf"
              className="hidden"
              onChange={(event) => { selectBerkas(event.target.files?.[0]); event.target.value = '' }}
            />
            {berkas ? (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white border border-emerald-200 text-[10px] font-black text-red-700">PDF</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-gray-800" title={berkas.name}>{berkas.name}</div>
                  <div className="text-[11px] text-gray-500">{(berkas.size / (1024 * 1024)).toFixed(2)} MB</div>
                </div>
                <label htmlFor="kepanitiaan-berkas" className="cursor-pointer rounded-lg border border-gray-300 bg-white px-3 py-1.5 font-semibold text-gray-700 hover:bg-gray-50">Ganti</label>
                <button type="button" onClick={() => setBerkas(null)} className="rounded-lg px-2 py-1.5 font-semibold text-red-600 hover:bg-red-50">Hapus</button>
              </div>
            ) : (
              <label
                htmlFor="kepanitiaan-berkas"
                onDragOver={(event) => { event.preventDefault(); setIsDragging(true) }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(event) => { event.preventDefault(); setIsDragging(false); selectBerkas(event.dataTransfer.files?.[0]) }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${isDragging ? 'border-[#0F5132] bg-emerald-50' : 'border-gray-300 bg-gray-50 hover:border-[#0F5132]/60 hover:bg-emerald-50/50'}`}
              >
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-[#E6F4EA] text-lg text-[#0F5132]">⇧</div>
                <div className="text-gray-700">
                  <span className="font-bold">Tarik dokumen ke sini</span> atau <span className="font-bold text-[#0F5132] underline">pilih file</span>
                </div>
                <div className="mt-1 text-[11px] text-gray-400">Format PDF, maksimal 5 MB</div>
              </label>
            )}
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-3">
            <div>
              <div className="font-bold text-slate-800">Struktur Kepanitiaan *</div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Wajib: 1 Ketua dan minimal 1 Anggota. Posisi Wakil Ketua, Sekretaris, dan Bendahara bersifat opsional.
              </p>
            </div>
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <TendikCascadeSelect
                userId={userId}
                selectedUserId={pickId}
                excludeIds={excludedMemberIds}
                nonTendikOptions={nonTendikCandidates}
                loadingNonTendik={loadingCandidates}
                defaultCategory="tendik"
                onChange={({ userId: nextId, user: nextUser, kasiId }) => {
                  setPickId(nextId || '')
                  setPickUser(nextUser || null)
                  setPickKasiId(kasiId || null)
                }}
              />
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
                <select value={pickPeran} onChange={(e) => setPickPeran(e.target.value)} className={`${inputClass} bg-white sm:col-span-9`}>
                  {peranOptions.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                <button type="button" onClick={addMember} className="sm:col-span-3 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[#0F5132] font-bold hover:bg-emerald-100 cursor-pointer">
                  + Tambah
                </button>
              </div>
            </div>
            {members.length === 0 ? (
              <p className="text-gray-400">Belum ada anggota yang ditambahkan.</p>
            ) : (
              <ul className="divide-y divide-gray-100 border border-gray-200 rounded-xl">
                {members.map((m) => (
                  <li key={m.idPengguna} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-gray-800 truncate">{m.nama}</div>
                      <div className="text-gray-500 truncate">{m.jabatan} · <strong>{m.peran}</strong></div>
                    </div>
                    <button type="button" onClick={() => setMembers((list) => list.filter((x) => x.idPengguna !== m.idPengguna))} className="text-red-600 font-semibold shrink-0">Hapus</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="px-3 sm:px-6 py-3 bg-gray-50 border-t border-gray-100 flex flex-wrap shrink-0 justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold">Batal</button>
          <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold disabled:opacity-60">
            {saving ? 'Menyimpan...' : 'Simpan Kepanitiaan'}
          </button>
        </div>
      </form>
    </div>
  )
}

function TambahAnggotaModal({ userId, detail, onClose, onSaved }) {
  const [candidates, setCandidates] = useState([])
  const [loadingCandidates, setLoadingCandidates] = useState(true)
  const [idAnggota, setIdAnggota] = useState('')
  const [peran, setPeran] = useState('Anggota')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const minStartDate = useMemo(todayString, [])

  useEffect(() => {
    let active = true
    fetchCalonAnggota(userId)
      .then((res) => { if (active) setCandidates(res.data || []) })
      .catch((err) => { if (active) setError(err.message) })
      .finally(() => { if (active) setLoadingCandidates(false) })
    return () => { active = false }
  }, [userId])

  const available = candidates.filter((candidate) => {
    const assigned = detail.anggota.find((member) => Number(member.idPengguna) === Number(candidate.id))
    return !assigned || assigned.statusRespons === 'ditolak'
  })
  const ketuaSudahDiterima = detail.anggota.some(
    (member) => member.peran === 'Ketua' && member.statusRespons !== 'ditolak',
  )
  const peranOptions = PERAN_LIST.filter((role) => role !== 'Ketua' || !ketuaSudahDiterima)
  const selectedMember = available.find((candidate) => String(candidate.id) === idAnggota)
  const anggotaDitolak = selectedMember
    && detail.anggota.some((member) => Number(member.idPengguna) === Number(selectedMember.id) && member.statusRespons === 'ditolak')

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      await tambahAnggotaKepanitiaan(detail.id, {
        idPengguna: userId,
        idAnggota: Number(idAnggota),
        peran,
      })
      await onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="work-modal fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <form onSubmit={handleSubmit} className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
        <div className="px-6 py-4 bg-[#0F5132] text-white flex items-center justify-between">
          <h3 className="font-bold text-base">Tambah Anggota Kepanitiaan</h3>
          <button type="button" onClick={onClose} disabled={saving} className="text-xl font-bold px-1 disabled:opacity-60" aria-label="Tutup">×</button>
        </div>
        <div className="p-6 space-y-4 text-xs">
          {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700">{error}</div>}
          <div>
            <label htmlFor="anggota-baru" className="block font-bold text-gray-700 mb-1">Anggota *</label>
            <select
              id="anggota-baru"
              required
              value={idAnggota}
              onChange={(event) => setIdAnggota(event.target.value)}
              disabled={loadingCandidates || saving || available.length === 0}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs bg-white disabled:bg-gray-100"
            >
              <option value="">
                {loadingCandidates ? 'Memuat pengguna...' : available.length ? 'Pilih anggota' : 'Tidak ada pengguna yang dapat ditambahkan'}
              </option>
              {available.map((candidate) => {
                const wasRejected = detail.anggota.some(
                  (member) => Number(member.idPengguna) === Number(candidate.id) && member.statusRespons === 'ditolak',
                )
                return (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.nama} — {candidate.jabatan}{wasRejected ? ' (Undang ulang)' : ''}
                  </option>
                )
              })}
            </select>
          </div>
          <div>
            <label htmlFor="peran-anggota-baru" className="block font-bold text-gray-700 mb-1">Peran *</label>
            <select
              id="peran-anggota-baru"
              value={peran}
              onChange={(event) => setPeran(event.target.value)}
              disabled={saving}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs bg-white disabled:bg-gray-100"
            >
              {peranOptions.map((role) => <option key={role} value={role}>{role}</option>)}
            </select>
          </div>
          {anggotaDitolak && <p className="text-amber-700">Anggota ini pernah menolak; undangan ulang akan mengatur responsnya menjadi Menunggu.</p>}
        </div>
        <div className="px-6 py-3 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold disabled:opacity-60">Batal</button>
          <button type="submit" disabled={saving || loadingCandidates || !available.length} className="px-5 py-2 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold disabled:opacity-60">
            {saving ? 'Mengirim...' : anggotaDitolak ? 'Undang Ulang' : 'Kirim Undangan'}
          </button>
        </div>
      </form>
    </div>
  )
}

export default function KepanitiaanPage({ user }) {
  const userId = user?.id ?? user?.id_pengguna
  const isKepalaKantor = user?.roleKey === 'kepalaKantor'
  const canCreate = user?.roleKey === 'superadmin' || isKepalaKantor
  const isDekan = getRoleDefinition(user)?.code === 'LEVEL_1_DEKAN'
  const today = useMemo(todayString, [])
  const [kaKantorTab, setKaKantorTab] = useState('kelola')

  const [items, setItems] = useState([])
  const [pengajuanSk, setPengajuanSk] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('Semua')
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [showPengajuanModal, setShowPengajuanModal] = useState(false)
  const [editPengajuanItem, setEditPengajuanItem] = useState(null)
  const [deletePengajuanTarget, setDeletePengajuanTarget] = useState(null)
  const [deletingPengajuan, setDeletingPengajuan] = useState(false)
  const [activeSubmission, setActiveSubmission] = useState(null)
  const [showAddMember, setShowAddMember] = useState(false)
  const { showSuccess } = useNotification()
  const setToast = (msg) => { if (msg) showSuccess(msg) }

  const loadList = useCallback(async () => {
    if (!userId) return
    setLoading(true)
    setError('')
    try {
      const [res, skRes] = await Promise.all([
        fetchKepanitiaanList(userId),
        canCreate || isDekan
          ? fetchPengajuanSkList(userId).catch(() => ({ data: [] }))
          : Promise.resolve({ data: [] }),
      ])
      setItems(res.data || [])
      setPengajuanSk(skRes.data || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [userId, canCreate, isDekan])

  useEffect(() => { loadList() }, [loadList])

  useEffect(() => {
    if (!selectedId) { setDetail(null); return undefined }
    let active = true
    setDetailLoading(true)
    setDetailError('')
    fetchKepanitiaanDetail(selectedId, userId)
      .then((res) => { if (active) setDetail(res.data) })
      .catch((err) => { if (active) setDetailError(err.message) })
      .finally(() => { if (active) setDetailLoading(false) })
    return () => { active = false }
  }, [selectedId, userId])

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('id')
    return items.filter((item) => {
      const matchesText = !q || `${item.namaKegiatan} ${item.dasarPenugasan || ''} ${item.namaKetua || ''}`.toLocaleLowerCase('id').includes(q)
      const matchesStatus = statusFilter === 'Semua' || getStatus(item, today) === statusFilter
      return matchesText && matchesStatus
    })
  }, [items, search, statusFilter, today])

  async function handleOpenBerkas() {
    try {
      const blob = await fetchBerkasBlob(selectedId, userId)
      const url = URL.createObjectURL(blob)
      window.open(url, '_blank', 'noopener')
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (err) {
      setDetailError(err.message)
    }
  }

  async function handleMemberAdded() {
    setShowAddMember(false)
    await loadList()
    setDetailError('')
    try {
      const res = await fetchKepanitiaanDetail(selectedId, userId)
      setDetail(res.data)
    } catch (err) {
      setDetailError(err.message)
    }
  }

  const title = canCreate ? 'Manajemen Kepanitiaan' : 'Pantau Kepanitiaan'

  if (!userId) return <div className="p-8 text-sm text-gray-500">Sesi login tidak ditemukan.</div>

  // ─── Detail ───
  if (selectedId) {
    const countRespons = (status) => (detail?.anggota || []).filter((a) => a.statusRespons === status).length
    return (
      <div data-work-page className="admin-page-spacing p-6 sm:p-8 space-y-5">
        <button type="button" onClick={() => setSelectedId(null)} className="px-3.5 py-2 rounded-xl bg-white hover:bg-gray-50 border border-gray-200 text-xs font-bold text-gray-700">
          ← Kembali ke daftar kepanitiaan
        </button>
        {detailLoading ? (
          <div className="h-40 bg-white rounded-2xl border border-gray-200 animate-pulse" />
        ) : detailError && !detail ? (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">{detailError}</div>
        ) : detail && (
          <>
            {detailError && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">{detailError}</div>}
            <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-[#0B1C30]">{detail.namaKegiatan}</h2>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10.5px] font-bold text-slate-700">
                      {detail.jenisDokumen || 'SK'}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    Nomor Dokumen (SK / Surat Tugas): <strong>{detail.nomorSk || detail.dasarPenugasan || 'Belum dicantumkan'}</strong>
                  </p>
                  {detail.konsideran && (
                    <div className="mt-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                      <span className="text-[10px] font-bold uppercase text-slate-500">Konsideran: </span>
                      <span>{detail.konsideran}</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canCreate && detail.statusKepanitiaan === 'aktif' && (
                    <button type="button" onClick={() => setShowAddMember(true)} className="px-3 py-1.5 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-semibold">
                      + Tambah Anggota
                    </button>
                  )}
                  <Badge className={STATUS_STYLE[getStatus(detail, today)]}>{getStatus(detail, today)}</Badge>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <Info label="Periode" value={`${formatDate(detail.periodeMulai)} – ${formatDate(detail.periodeSelesai)}`} />
                <Info label="Dibuat oleh" value={detail.namaPembuat} />
                <Info label="Jumlah anggota" value={detail.anggota.filter((a) => a.statusRespons !== 'ditolak').length} />
              </div>
              {detail.adaBerkas ? (
                <button type="button" onClick={handleOpenBerkas} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs font-semibold text-blue-700">
                  📄 Buka dokumen draf / SK: {detail.berkasNama}
                </button>
              ) : (
                <p className="text-xs text-gray-400">Dokumen draf / SK belum diunggah.</p>
              )}
            </div>
            {/* FR-03 (#53): Card statistik Ditolak dihapus agar selaras dengan aturan SK mengikat */}
            <div className={`grid gap-3 ${canCreate ? 'grid-cols-1 min-[400px]:grid-cols-2' : 'grid-cols-2'}`}>
              {['diterima', 'menunggu'].map((status) => (
                <div key={status} className={`rounded-2xl border p-4 ${RESPONS_STYLE[status]}`}>
                  <div className="text-2xl font-black">{countRespons(status)}</div>
                  <div className="text-xs font-semibold">{RESPONS_LABEL[status]}</div>
                </div>
              ))}
            </div>
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-x-auto" tabIndex={0} role="region" aria-label="Daftar anggota kepanitiaan">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="bg-emerald-50/85 border-b border-emerald-200/80 text-[#0F5132] font-bold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="px-4 py-3.5">Nama</th>
                    <th className="px-4 py-3.5">Jabatan / Unit</th>
                    <th className="px-4 py-3.5">Peran</th>
                    <th className="px-4 py-3.5">Respons</th>
                    <th className="px-4 py-3.5">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700">
                  {detail.anggota.map((a) => (
                    <tr key={a.id}>
                      <td className="px-3 py-3 font-semibold text-gray-900">{a.nama}</td>
                      <td className="px-3 py-3">{a.jabatan}<div className="text-[10px] text-gray-400">{a.unit}</div></td>
                      <td className="px-3 py-3 font-semibold">{a.peran}</td>
                      <td className="px-3 py-3"><Badge className={RESPONS_STYLE[a.statusRespons]}>{RESPONS_LABEL[a.statusRespons]}</Badge></td>
                      <td className="px-3 py-3 text-gray-500">
                        {a.statusRespons === 'ditolak' ? `${a.alasanPenolakan || '—'} (${a.tglRespons || '—'})` : a.tglRespons || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PantauTugasKepanitiaan
              idKepanitiaan={detail.id}
              userId={userId}
              anggota={detail.anggota}
            />
          </>
        )}
        {showAddMember && detail && (
          <TambahAnggotaModal
            userId={userId}
            detail={detail}
            onClose={() => setShowAddMember(false)}
            onSaved={handleMemberAdded}
          />
        )}
      </div>
    )
  }

  const pendingSubmissions = useMemo(
    () => pengajuanSk.filter((s) => s.status === 'pending_admin' || s.status === 'menunggu_penyusunan_anggota'),
    [pengajuanSk]
  )

  async function handlePreviewPengajuanSk(submissionId) {
    try {
      const { blobUrl } = await fetchPengajuanSkFileBlob(submissionId, userId)
      window.open(blobUrl, '_blank', 'noopener,noreferrer')
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleConfirmDeletePengajuan() {
    if (!deletePengajuanTarget) return
    setDeletingPengajuan(true)
    setError('')
    try {
      await deletePengajuanSk(deletePengajuanTarget.id, userId)
      setDeletePengajuanTarget(null)
      setToast('Pengajuan SK Kepanitiaan berhasil dihapus.')
      setTimeout(() => setToast(''), 3500)
      await loadList()
    } catch (err) {
      setError(err.message)
      setDeletePengajuanTarget(null)
    } finally {
      setDeletingPengajuan(false)
    }
  }

  // ─── Daftar ───
  return (
    <div data-work-page className="admin-page-spacing p-6 sm:p-8 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">{title}</h1>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {/* FR-01 (#51): Tombol Buat Kepanitiaan (Upload SK) khusus Dekan */}
          {isDekan && (
            <button
              type="button"
              onClick={() => {
                setEditPengajuanItem(null)
                setShowPengajuanModal(true)
              }}
              className="h-8.5 px-3.5 rounded-xl bg-gradient-to-b from-[#115e36] to-[#0b4627] hover:from-[#157041] hover:to-[#0e5430] text-white text-[11.5px] font-semibold shadow-xs cursor-pointer"
            >
              + Buat Kepanitiaan
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setActiveSubmission(null)
                setShowForm(true)
              }}
              className="h-8.5 px-3.5 rounded-xl bg-gradient-to-b from-[#115e36] to-[#0b4627] hover:from-[#157041] hover:to-[#0e5430] text-white text-[11.5px] font-semibold shadow-xs cursor-pointer"
            >
              + Tambah Kepanitiaan
            </button>
          )}
        </div>
      </div>

      {isKepalaKantor && (
        <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 shadow-2xs">
          <button
            type="button"
            onClick={() => setKaKantorTab('kelola')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              kaKantorTab === 'kelola' ? 'bg-[#0F5132] text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Permintaan Dekan &amp; Kelola ({pendingSubmissions.length})
          </button>
          <button
            type="button"
            onClick={() => setKaKantorTab('saya')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              kaKantorTab === 'saya' ? 'bg-[#0F5132] text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Kepanitiaan Saya
          </button>
        </div>
      )}

      {isKepalaKantor && kaKantorTab === 'saya' ? (
        <KepanitiaanSaya user={user} />
      ) : (
      <>
      {/* Tahap 6 (#51, #24, #25) & Tahap 7D: Daftar Permintaan Kepanitiaan Masuk dari Dekan */}
      {canCreate && pendingSubmissions.length > 0 && (
        <section className="bg-amber-50/70 rounded-2xl border border-amber-200 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-extrabold text-amber-950">
                Permintaan Kepanitiaan Masuk dari Dekan
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 text-[11px] font-extrabold">
                {pendingSubmissions.length} Menunggu Penyusunan Anggota
              </span>
            </div>
          </div>
          <div className="space-y-2">
            {pendingSubmissions.map((sub) => (
              <div
                key={sub.id}
                className="bg-white rounded-xl border border-amber-200/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 font-bold text-slate-900">
                    <span>📄 {sub.namaKepanitiaan || sub.skFileName || `Pengajuan #${sub.id}`}</span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700">
                      {sub.jenisDokumen || 'SK'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Diajukan oleh <strong>{sub.namaPengaju}</strong> · {sub.createdAt}
                    {sub.skFileName ? ` · Lampiran: ${sub.skFileName}` : ' · Tanpa lampiran dokumen'}
                  </div>
                  {sub.konsideran && (
                    <div className="text-[11px] text-slate-700 mt-1">
                      <strong>Konsideran:</strong> {sub.konsideran}
                    </div>
                  )}
                  {sub.catatanDekan && (
                    <div className="text-[11px] text-slate-700 mt-0.5">
                      <strong>Catatan:</strong> {sub.catatanDekan}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {sub.skFilePath && (
                    <button
                      type="button"
                      onClick={() => handlePreviewPengajuanSk(sub.id)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-[11px] font-semibold cursor-pointer"
                    >
                      👁 Lihat Dokumen
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSubmission(sub)
                      setShowForm(true)
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-[11px] font-bold cursor-pointer"
                  >
                    Susun Anggota &amp; Proses
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Tahap 6 (#51): Status Pengajuan SK Kepanitiaan di sisi Dekan */}
      {isDekan && pengajuanSk.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-extrabold text-slate-900">
            Status Pengajuan SK Kepanitiaan Saya ({pengajuanSk.length})
          </h2>
          <div className="divide-y divide-slate-100">
            {pengajuanSk.map((sub) => (
              <div key={sub.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">📄 {sub.skFileName}</div>
                  <div className="text-[11px] text-slate-500">
                    Dikirim: {sub.createdAt}
                    {sub.namaKepanitiaan ? ` · Kepanitiaan: ${sub.namaKepanitiaan}` : ''}
                  </div>
                  {sub.catatanDekan && (
                    <div className="text-[11px] text-slate-600 mt-0.5">Catatan: {sub.catatanDekan}</div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handlePreviewPengajuanSk(sub.id)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 text-[11px] font-semibold cursor-pointer"
                  >
                    👁 Preview SK
                  </button>
                  {sub.status === 'pending_admin' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditPengajuanItem(sub)
                          setShowPengajuanModal(true)
                        }}
                        className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-[11px] font-semibold cursor-pointer"
                      >
                        ✏️ Edit File
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletePengajuanTarget(sub)}
                        className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-[11px] font-semibold cursor-pointer"
                      >
                        🗑 Hapus
                      </button>
                    </>
                  )}
                  <Badge
                    className={
                      sub.status === 'processed'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200'
                    }
                  >
                    {sub.status === 'processed' ? 'Sudah Diproses' : 'Menunggu Verifikasi Admin'}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama kepanitiaan, SK, atau ketua" className="flex-1 px-3 py-2.5 border border-gray-200 rounded-xl text-xs bg-white" />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2.5 border border-gray-200 rounded-xl text-xs bg-white">
          {['Semua', 'Akan Datang', 'Berlangsung', 'Melewati Jadwal', 'Selesai'].map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
          <span>{error}</span>
          <button type="button" onClick={loadList} className="ml-auto px-3 py-1 rounded-lg bg-red-100 font-semibold">Coba Lagi</button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-x-auto" tabIndex={0} role="region" aria-label="Daftar kepanitiaan">
        <table className="w-full min-w-[900px] text-left text-xs">
          <thead className="bg-emerald-50/85 border-b border-emerald-200/80 text-[#0F5132] font-bold uppercase tracking-wider text-[11px]">
            <tr>
              <th className="px-4 py-3.5">Nama Kepanitiaan</th>
              <th className="px-4 py-3.5">Periode</th>
              <th className="px-4 py-3.5">Ketua</th>
              <th className="px-4 py-3.5 text-center">Anggota</th>
              <th className="px-4 py-3.5">Respons</th>
              <th className="px-4 py-3.5">Status</th>
              <th className="px-4 py-3.5 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-gray-700">
            {loading ? (
              <tr><td colSpan="7" className="px-3 py-10 text-center text-gray-400">Memuat data...</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan="7" className="px-3 py-10 text-center text-gray-400">
                {items.length === 0 ? 'Belum ada kepanitiaan yang tercatat.' : 'Tidak ada kepanitiaan yang cocok dengan filter.'}
              </td></tr>
            ) : filtered.map((item) => {
              const status = getStatus(item, today)
              return (
                <tr key={item.id} onClick={() => setSelectedId(item.id)} className="cursor-pointer hover:bg-teal-50/60">
                  <td className="px-3 py-3 align-top">
                    <div className="font-semibold text-gray-900">{item.namaKegiatan}</div>
                    {item.dasarPenugasan && <div className="text-[10px] text-gray-400 mt-0.5">{item.dasarPenugasan}</div>}
                    {item.adaBerkas && <div className="text-[10px] text-blue-700 mt-0.5">📄 Dokumen SK terlampir</div>}
                  </td>
                  <td className="px-3 py-3 align-top whitespace-nowrap">{formatDate(item.periodeMulai)} – {formatDate(item.periodeSelesai)}</td>
                  <td className="px-3 py-3 align-top">{item.namaKetua || '—'}</td>
                  <td className="px-3 py-3 align-top text-center font-semibold">{item.jumlahAnggota}</td>
                  <td className="px-3 py-3 align-top text-[11px] text-gray-600">
                    {item.diterima} diterima · {item.menunggu} menunggu
                  </td>
                  <td className="px-3 py-3 align-top"><Badge className={STATUS_STYLE[status]}>{status}</Badge></td>
                  <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelectedId(item.id)
                      }}
                      className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[#0F5132] hover:bg-emerald-100 text-[11px] font-bold cursor-pointer"
                    >
                      Lihat Detail
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {showForm && (
        <ProsesSkSplitModal
          userId={userId}
          submission={activeSubmission}
          onClose={() => {
            setShowForm(false)
            setActiveSubmission(null)
          }}
          onSaved={() => {
            setShowForm(false)
            setActiveSubmission(null)
            setToast('Kepanitiaan berhasil diverifikasi dan disimpan.')
            setTimeout(() => setToast(''), 3500)
            loadList()
          }}
        />
      )}

      {showPengajuanModal && (
        <BuatPengajuanSkModal
          userId={userId}
          editSubmission={editPengajuanItem}
          onClose={() => {
            setShowPengajuanModal(false)
            setEditPengajuanItem(null)
          }}
          onSubmitted={(wasEdit) => {
            setShowPengajuanModal(false)
            setEditPengajuanItem(null)
            setToast(
              wasEdit
                ? 'Pengajuan SK Kepanitiaan berhasil diperbarui.'
                : 'Pengajuan SK Kepanitiaan berhasil dikirim ke Superadmin.'
            )
            setTimeout(() => setToast(''), 3500)
            loadList()
          }}
        />
      )}

      {deletePengajuanTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-rose-700 text-white">
              <h3 className="font-bold text-base">Hapus Pengajuan SK Kepanitiaan</h3>
            </div>
            <div className="p-6 text-xs text-slate-600 space-y-2">
              <p>
                Apakah Anda yakin ingin menghapus pengajuan SK{' '}
                <strong className="text-slate-900">{deletePengajuanTarget.skFileName}</strong>?
              </p>
              <p className="text-slate-500">
                Pengajuan akan dibatalkan dan dihapus dari antrean verifikasi Superadmin.
              </p>
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingPengajuan}
                onClick={() => setDeletePengajuanTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingPengajuan}
                onClick={handleConfirmDeletePengajuan}
                className="px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
              >
                {deletingPengajuan ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  )
}

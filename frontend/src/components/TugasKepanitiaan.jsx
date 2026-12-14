import { useNotification } from '../context/NotificationContext'
import { useCallback, useEffect, useMemo, useState } from 'react'
import AssignmentDetailModal from './AssignmentDetailModal'
import {
  buatTugasKepanitiaan,
  fetchTugasKepanitiaan,
  updateProgresTugas,
  tutupKepanitiaan,
} from '../services/kepanitiaanApi'

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const STATUS_STYLE = {
  Ditugaskan: 'bg-amber-50 text-amber-700 border-amber-200',
  Diterima: 'bg-blue-50 text-blue-700 border-blue-200',
  Dikerjakan: 'bg-blue-50 text-blue-700 border-blue-200',
  Selesai: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Ditolak: 'bg-red-50 text-red-700 border-red-200',
  Dibatalkan: 'bg-gray-100 text-gray-600 border-gray-200',
}
const PRIORITAS_STYLE = {
  Tinggi: 'bg-red-50 text-red-700 border-red-200',
  Sedang: 'bg-amber-50 text-amber-700 border-amber-200',
  Rendah: 'bg-blue-50 text-blue-700 border-blue-200',
}

function formatDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '')
  return m ? `${m[3]} ${BULAN[Number(m[2]) - 1]} ${m[1]}` : '—'
}

function Pill({ className, children }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${className}`}>
      {children}
    </span>
  )
}

function ProgressBar({ value }) {
  return (
    <div className="w-full h-1.5 rounded-full bg-gray-200 overflow-hidden">
      <div className="h-full rounded-full bg-[#0F5132]" style={{ width: `${value}%` }} />
    </div>
  )
}

function TaskPointsView({ tugas }) {
  const items = Array.isArray(tugas?.rincianTugas) && tugas.rincianTugas.length > 0
    ? tugas.rincianTugas
    : Array.isArray(tugas?.task_items) && tugas.task_items.length > 0
    ? tugas.task_items
    : null

  if (items && items.length > 1) {
    return (
      <ol className="list-decimal pl-4 space-y-0.5">
        {items.map((pt, idx) => (
          <li key={idx}>{pt}</li>
        ))}
      </ol>
    )
  }
  return <div>{items ? items[0] : tugas?.deskripsi}</div>
}

function BeriTugasModal({ anggota, saving, error, onClose, onSubmit }) {
  const [form, setForm] = useState({ idPenerima: '', prioritas: 'Sedang', tenggat: '' })
  const [taskItems, setTaskItems] = useState([''])
  const [localError, setLocalError] = useState('')
  const setField = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }))
  const inputClass = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-xs bg-white'

  function handleAddPoint() {
    setTaskItems((prev) => [...prev, ''])
  }

  function handleUpdatePoint(index, value) {
    setTaskItems((prev) => prev.map((item, idx) => (idx === index ? value : item)))
  }

  function handleRemovePoint(index) {
    setTaskItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev))
  }

  function handleFormSubmit(event) {
    event.preventDefault()
    setLocalError('')
    const cleaned = taskItems.map((x) => x.trim()).filter(Boolean)
    if (cleaned.length === 0) {
      setLocalError('Minimal satu poin rincian tugas wajib diisi.')
      return
    }
    const todayWib = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())
    if (!form.tenggat || String(form.tenggat).slice(0, 10) < todayWib) {
      setLocalError('Tenggat waktu tugas kepanitiaan tidak boleh sebelum tanggal hari ini.')
      return
    }
    const deskripsi =
      cleaned.length === 1
        ? cleaned[0]
        : cleaned.map((pt, idx) => `${idx + 1}. ${pt}`).join('\n')
    onSubmit({
      ...form,
      deskripsi,
      rincianTugas: cleaned,
      task_items: cleaned,
    })
  }

  return (
    <div className="work-modal fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <form
        onSubmit={handleFormSubmit}
        className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-4 bg-[#0F5132] text-white flex items-center justify-between">
          <h3 className="font-bold text-base">Beri Tugas Kepanitiaan</h3>
          <button type="button" onClick={onClose} className="text-xl font-bold px-1" aria-label="Tutup">×</button>
        </div>
        <div className="p-6 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
          {(localError || error) && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700">{localError || error}</div>
          )}
          <div>
            <label className="block font-bold text-gray-700 mb-1">Penerima tugas *</label>
            <select required value={form.idPenerima} onChange={setField('idPenerima')} className={inputClass}>
              <option value="">Pilih anggota</option>
              {anggota.map((a) => (
                <option key={a.idPengguna} value={a.idPengguna}>{a.nama} — {a.peran}</option>
              ))}
            </select>
          </div>
          {/* FR-05 (#72): Tombol + Tambah di atas kolom deskripsi untuk input poin rincian tugas dinamis */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="block font-bold text-gray-700">Deskripsi / Rincian Tugas *</label>
              <button
                type="button"
                onClick={handleAddPoint}
                className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[#0F5132] hover:bg-emerald-100 text-[11px] font-bold cursor-pointer"
              >
                + Tambah
              </button>
            </div>
            <div className="space-y-2">
              {taskItems.map((val, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <span className="mt-2 text-[11px] font-bold text-slate-500 w-5 shrink-0">{idx + 1}.</span>
                  <input
                    type="text"
                    required={idx === 0}
                    maxLength={400}
                    value={val}
                    onChange={(e) => handleUpdatePoint(idx, e.target.value)}
                    placeholder={`Poin Tugas ${idx + 1}...`}
                    className={inputClass}
                  />
                  {taskItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemovePoint(idx)}
                      title="Hapus poin tugas"
                      className="px-2.5 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 font-bold shrink-0 cursor-pointer"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-gray-700 mb-1">Prioritas *</label>
              <select value={form.prioritas} onChange={setField('prioritas')} className={inputClass}>
                {['Tinggi', 'Sedang', 'Rendah'].map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Tenggat *</label>
              <input type="date" required min={new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())} value={form.tenggat} onChange={setField('tenggat')} className={inputClass} />
            </div>
          </div>
        </div>
        <div className="px-6 py-3 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold">Batal</button>
          <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold disabled:opacity-60">
            {saving ? 'Menyimpan...' : 'Berikan Tugas'}
          </button>
        </div>
      </form>
    </div>
  )
}

function TugasAnggotaCard({ tugas, onSimpan }) {
  const minPersen = Number(tugas.persenProgres ?? tugas.persen_progres ?? 0)
  const [persen, setPersen] = useState(minPersen)
  const [catatan, setCatatan] = useState(tugas.catatanProgres || '')
  const [proofFile, setProofFile] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setPersen(Number(tugas.persenProgres ?? tugas.persen_progres ?? 0))
    setCatatan(tugas.catatanProgres || '')
    setProofFile(null)
  }, [tugas.persenProgres, tugas.persen_progres, tugas.catatanProgres, tugas.status])

  const bisaUbah = ['Diterima', 'Dikerjakan'].includes(tugas.status)
  const berubah = persen !== minPersen || catatan.trim() !== (tugas.catatanProgres || '') || Boolean(proofFile)

  function handleProofSelect(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const extMimeMap = {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      pdf: 'application/pdf',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }
    const allowedMimes = [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ]
    const rawMime = String(file.type || '').toLowerCase().trim()
    const ext = String(file.name || '').split('.').pop()?.toLowerCase() || ''
    const resolvedMime =
      rawMime === 'image/jpg'
        ? 'image/jpeg'
        : allowedMimes.includes(rawMime)
          ? rawMime
          : extMimeMap[ext] || ''
    if (!resolvedMime) {
      setError('Bukti harus berupa PDF, DOC, DOCX, JPG, PNG, atau WEBP.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Ukuran bukti maksimal 5 MB.')
      return
    }
    setError('')
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const base64 = result.includes(',') ? result.split(',')[1] : result
      setProofFile({
        berkasNama: file.name,
        jenisBerkas: resolvedMime,
        berkasDataBase64: base64,
      })
    }
    reader.readAsDataURL(file)
  }

  async function simpan() {
    if (Number(persen) < minPersen) {
      setError(`Progres tidak dapat diturunkan dari ${minPersen}%.`)
      setPersen(minPersen)
      return
    }
    setSaving(true)
    setError('')
    try {
      await onSimpan(tugas, Math.max(minPersen, Number(persen)), catatan.trim(), proofFile)
      setProofFile(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="text-sm font-bold text-[#0B1C30] max-w-2xl">
          <TaskPointsView tugas={tugas} />
        </div>
        <div className="flex gap-1.5">
          <Pill className={PRIORITAS_STYLE[tugas.prioritas] || PRIORITAS_STYLE.Sedang}>Prioritas {tugas.prioritas}</Pill>
          <Pill className={STATUS_STYLE[tugas.status] || STATUS_STYLE.Diterima}>{tugas.status}</Pill>
        </div>
      </div>
      <div className="text-xs text-gray-500">
        Dari Ketua: <strong>{tugas.namaPemberi}</strong> · Tenggat: <strong>{formatDate(tugas.tenggat)}</strong>
      </div>

      {bisaUbah ? (
        <div className="space-y-3 pt-1">
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-bold text-gray-700">Progres pekerjaan</span>
              <span className="font-black text-[#0F5132]">{persen}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={Math.max(minPersen, Number(persen || 0))}
              onInput={(e) => {
                const v = Math.max(minPersen, Number(e.target.value))
                e.target.value = String(v)
                setPersen(v)
              }}
              onChange={(e) => {
                const v = Math.max(minPersen, Number(e.target.value))
                e.target.value = String(v)
                setPersen(v)
              }}
              className="w-full accent-[#0F5132]"
            />
            <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50/55 p-3 space-y-2">
              <p className="text-[11px] font-semibold text-[#0F5132]">
                {persen === 100
                  ? 'Bukti Progres — Surat / Foto (Opsional). Progres 100% akan otomatis tercatat ke Logbook Kepanitiaan.'
                  : 'Bukti Progres — Surat / Foto (Opsional)'}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600 truncate">
                  {proofFile ? `✓ ${proofFile.berkasNama}` : 'Belum ada bukti (PDF, DOC, DOCX, JPG, PNG maks. 5 MB)'}
                </span>
                <div className="flex items-center gap-1.5">
                  {proofFile && (
                    <button
                      type="button"
                      onClick={() => setProofFile(null)}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white text-rose-600 text-[11px] font-semibold cursor-pointer"
                    >
                      Hapus
                    </button>
                  )}
                  <label className="px-3 py-1.5 rounded-lg bg-[#0F5132] hover:bg-[#146c43] text-white text-[11px] font-semibold cursor-pointer">
                    <span>{proofFile ? 'Ganti Bukti' : 'Unggah Bukti'}</span>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png"
                      onChange={handleProofSelect}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>
          <textarea
            rows={2}
            maxLength={500}
            value={catatan}
            onChange={(e) => setCatatan(e.target.value)}
            placeholder="Catatan progres (opsional)"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs"
          />
          {error && <div className="p-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>}
          <div className="flex justify-end">
            <button type="button" disabled={saving || !berubah} onClick={simpan} className="px-4 py-2 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold disabled:opacity-50">
              {saving ? 'Menyimpan...' : 'Simpan Progres'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-gray-700">Progres pekerjaan</span>
            <span className="font-black text-[#0F5132]">{tugas.persenProgres}%</span>
          </div>
          <ProgressBar value={tugas.persenProgres} />
          {tugas.catatanProgres && <div className="text-[11px] text-gray-600">Catatan: {tugas.catatanProgres}</div>}
        </div>
      )}
    </div>
  )
}

export default function TugasKepanitiaan({ idKepanitiaan, userId, onChanged }) {
  const [data, setData] = useState(null)
  const [detailTugasId, setDetailTugasId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [showCloseConfirm, setShowCloseConfirm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [closing, setClosing] = useState(false)
  const [formError, setFormError] = useState('')
  const [closeError, setCloseError] = useState('')
  const { showSuccess } = useNotification()
  const setToast = (msg) => { if (msg) showSuccess(msg) }

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setError('')
    try {
      const res = await fetchTugasKepanitiaan(idKepanitiaan, userId)
      setData(res.data)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [idKepanitiaan, userId])

  useEffect(() => { load() }, [load])

  const ringkasan = useMemo(() => {
    if (!data?.isKetua) return []
    return data.anggotaAktif.map((a) => {
      const milik = data.tugas.filter((t) => t.idPenerima === a.idPengguna)
      const valid = milik.filter((t) => t.status !== 'Dibatalkan')
      const rata = valid.length ? Math.round(valid.reduce((sum, t) => sum + t.persenProgres, 0) / valid.length) : 0
      return {
        ...a,
        jumlah: valid.length,
        selesai: valid.filter((t) => t.status === 'Selesai').length,
        rata,
      }
    })
  }, [data])

  function showToast(message) {
    setToast(message)
  }

  async function handleBeriTugas(form) {
    setSaving(true)
    setFormError('')
    try {
      const res = await buatTugasKepanitiaan(idKepanitiaan, {
        idPengguna: userId,
        idPenerima: Number(form.idPenerima),
        deskripsi: form.deskripsi,
        rincianTugas: form.rincianTugas,
        task_items: form.task_items,
        prioritas: form.prioritas,
        tenggat: form.tenggat,
      })
      setShowForm(false)
      showToast(res.message || 'Tugas berhasil diberikan.')
      await load(true)
    } catch (err) {
      setFormError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleSimpanProgres(tugas, persen, catatan, proofFile = null) {
    const payload = {
      idPengguna: userId,
      persenProgres: persen,
      catatan,
    }
    if (proofFile) {
      payload.berkasNama = proofFile.berkasNama
      payload.jenisBerkas = proofFile.jenisBerkas
      payload.berkasDataBase64 = proofFile.berkasDataBase64
    }
    const res = await updateProgresTugas(idKepanitiaan, tugas.id, payload)
    showToast(res.message || 'Progres berhasil diperbarui.')
    await load(true)
  }

  async function handleTutup() {
    setClosing(true)
    setCloseError('')
    try {
      const res = await tutupKepanitiaan(idKepanitiaan, userId)
      setShowCloseConfirm(false)
      showToast(res.message || 'Kepanitiaan diselesaikan.')
      await load(true)
      await onChanged?.()
    } catch (err) {
      setCloseError(err.message)
    } finally {
      setClosing(false)
    }
  }

  if (loading) return <div className="h-24 bg-white rounded-2xl border border-gray-200 animate-pulse" />
  if (error && !data) {
    return (
      <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
        <span>{error}</span>
        <button type="button" onClick={() => load()} className="ml-auto px-3 py-1 rounded-lg bg-red-100 font-semibold">Coba Lagi</button>
      </div>
    )
  }
  if (!data) return null
  const belumSelesai = data.tugas.filter((t) => !['Selesai', 'Dibatalkan'].includes(t.status)).length
  const logbookBelumValidasi = Number(data.logbookBelumValidasi || 0)
  const closeBlocked = belumSelesai > 0 || logbookBelumValidasi > 0
  const closeHintParts = []
  if (belumSelesai > 0) closeHintParts.push(`${belumSelesai} tugas belum selesai`)
  if (logbookBelumValidasi > 0) closeHintParts.push(`${logbookBelumValidasi} logbook belum divalidasi`)
  return (
    <section className="space-y-4">
      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold text-slate-900">Tugas Kepanitiaan</h2>
        {data.isKetua && !data.selesai && (
          <div className="flex flex-col items-end gap-1">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => { setFormError(''); setShowForm(true) }}
                disabled={data.anggotaAktif.length === 0}
                className="px-4 py-2 rounded-xl bg-[#004F28] hover:bg-[#003D1F] text-white text-xs font-semibold disabled:opacity-50"
              >
                + Beri Tugas
              </button>
              <button
                type="button"
                onClick={() => { setCloseError(''); setShowCloseConfirm(true) }}
                disabled={closeBlocked}
                className="px-4 py-2 rounded-xl border border-[#004F28] text-[#004F28] hover:bg-[#F2F7F3] text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Selesaikan Kepanitiaan
              </button>
            </div>
            {closeHintParts.length > 0 && (
              <span className="text-[11px] text-gray-500">
                Belum dapat ditutup: {closeHintParts.join(' & ')}.
              </span>
            )}
          </div>
        )}
      </div>

      {data.selesai && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          Kepanitiaan ini sudah diselesaikan. Tugas dan progres hanya dapat dilihat.
        </div>
      )}

      {data.isKetua ? (
        data.anggotaAktif.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center text-xs text-gray-400">
            Belum ada anggota lain yang menerima penugasan kepanitiaan ini.
          </div>
        ) : (
          <>
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel tugas anggota">
              <div className="px-4 py-3 text-sm font-bold text-slate-800 border-b border-slate-100">Progres Anggota</div>
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="bg-emerald-50/85 border-b border-emerald-200/80 text-[#0F5132] font-bold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="px-4 py-3.5">Anggota</th>
                    <th className="px-4 py-3.5">Peran</th>
                    <th className="px-4 py-3.5 text-center">Tugas</th>
                    <th className="px-4 py-3.5 text-center">Selesai</th>
                    <th className="px-4 py-3.5 w-56">Rata-rata progres</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700">
                  {ringkasan.map((a) => (
                    <tr key={a.idPengguna}>
                      <td className="px-3 py-3 font-semibold text-gray-900">{a.nama}<div className="text-[10px] font-normal text-gray-400">{a.jabatan}</div></td>
                      <td className="px-3 py-3">{a.peran}</td>
                      <td className="px-3 py-3 text-center font-semibold">{a.jumlah}</td>
                      <td className="px-3 py-3 text-center font-semibold">{a.selesai}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-between mb-1 text-[11px] font-bold text-gray-700"><span>{a.jumlah ? `${a.rata}%` : 'Belum ada tugas'}</span></div>
                        <ProgressBar value={a.rata} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel tugas kepanitiaan">
              <div className="px-4 py-3 text-sm font-bold text-slate-800 border-b border-slate-100">Daftar Tugas ({data.tugas.length})</div>
              <table className="w-full min-w-[860px] text-left text-xs">
                <thead className="bg-emerald-50/85 border-b border-emerald-200/80 text-[#0F5132] font-bold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="px-4 py-3.5">Penerima</th>
                    <th className="px-4 py-3.5">Tugas</th>
                    <th className="px-4 py-3.5">Prioritas / Tenggat</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5 w-48">Progres</th>
                    <th className="px-4 py-3.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700">
                  {data.tugas.length === 0 ? (
                    <tr><td colSpan="6" className="px-3 py-8 text-center text-gray-400">Belum ada tugas yang diberikan.</td></tr>
                  ) : data.tugas.map((t) => (
                    <tr key={t.id} className="align-top">
                      <td className="px-3 py-3 font-semibold text-gray-900">{t.namaPenerima}</td>
                      <td className="px-3 py-3 max-w-xs">
                        <TaskPointsView tugas={t} />
                        {t.catatanProgres && <div className="text-[11px] text-gray-500 mt-1">Catatan: {t.catatanProgres}</div>}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <Pill className={PRIORITAS_STYLE[t.prioritas] || PRIORITAS_STYLE.Sedang}>{t.prioritas}</Pill>
                        <div className="text-[11px] text-gray-500 mt-1">{formatDate(t.tenggat)}</div>
                      </td>
                      <td className="px-3 py-3"><Pill className={STATUS_STYLE[t.status] || STATUS_STYLE.Diterima}>{t.status}</Pill></td>
                      <td className="px-3 py-3">
                        <div className="text-[11px] font-bold text-gray-700 mb-1">{t.persenProgres}%</div>
                        <ProgressBar value={t.persenProgres} />
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDetailTugasId(t.id)}
                          className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[#0F5132] hover:bg-emerald-100 text-[11px] font-bold cursor-pointer"
                        >
                          Lihat Detail
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )
      ) : data.tugas.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center text-xs text-gray-400">
          Belum ada tugas dari Ketua untuk Anda.
        </div>
      ) : (
        <div className="space-y-3">
          {data.tugas.map((t) => (
            <TugasAnggotaCard key={t.id} tugas={t} onSimpan={handleSimpanProgres} />
          ))}
        </div>
      )}

      {showForm && (
        <BeriTugasModal
          anggota={data.anggotaAktif}
          saving={saving}
          error={formError}
          onClose={() => setShowForm(false)}
          onSubmit={handleBeriTugas}
        />
      )}
      {showCloseConfirm && (
        <div className="work-modal fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="close-kepanitiaan-title" className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#0F5132] text-white">
              <h3 id="close-kepanitiaan-title" className="font-bold text-base">Selesaikan Kepanitiaan</h3>
            </div>
            <div className="p-6 space-y-3 text-xs text-gray-600">
              <p>Setelah diselesaikan, kepanitiaan menjadi hanya baca dan tidak dapat dibuka kembali.</p>
              <p>Pastikan semua tugas sudah selesai atau dibatalkan sebelum melanjutkan.</p>
              {closeError && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700">{closeError}</div>}
            </div>
            <div className="px-6 py-3 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button type="button" onClick={() => setShowCloseConfirm(false)} disabled={closing} className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold disabled:opacity-60">
                Batal
              </button>
              <button type="button" onClick={handleTutup} disabled={closing} className="px-5 py-2 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold disabled:opacity-60">
                {closing ? 'Menyelesaikan...' : 'Ya, Selesaikan'}
              </button>
            </div>
          </div>
        </div>
      )}
      <AssignmentDetailModal
        isOpen={Boolean(detailTugasId)}
        onClose={() => setDetailTugasId(null)}
        assignmentId={detailTugasId}
        userId={userId}
      />
    </section>
  )
}
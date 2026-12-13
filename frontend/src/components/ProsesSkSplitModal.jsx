import { useEffect, useMemo, useState } from 'react'
import {
  createKepanitiaan,
  fetchCalonAnggota,
  fetchPengajuanSkFileBlob,
  fileToBase64,
  runOcrSk,
} from '../services/kepanitiaanApi'

const PERAN_LIST = ['Ketua', 'Wakil Ketua', 'Sekretaris', 'Bendahara', 'Anggota']
const MAX_SK_BYTES = 10 * 1024 * 1024

function todayLocalString() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * FR-02 (#24) & FR-03 (#25):
 * Modal Split-View Superadmin untuk memproses Pengajuan SK dari Dekan (atau unggah SK langsung):
 * - Panel Kiri : Live Preview SK (PDF / Image viewer via Blob URL terautentikasi + kontrol zoom)
 * - Panel Kanan: Form Tambah Kepanitiaan dengan autofill Gemini OCR + auto-matching pegawai
 * - Pop-up Konfirmasi Cross-Check sebelum penyimpanan final (tetap menjalankan validasi #23 & #26)
 */
export default function ProsesSkSplitModal({
  userId,
  submission = null,
  onClose,
  onSaved,
}) {
  const minStartDate = useMemo(todayLocalString, [])

  const [candidates, setCandidates] = useState([])
  const [loadingCandidates, setLoadingCandidates] = useState(true)

  // Preview SK state
  const [localFile, setLocalFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [previewMime, setPreviewMime] = useState('')
  const [previewName, setPreviewName] = useState(submission?.skFileName || '')
  const [loadingPreview, setLoadingPreview] = useState(Boolean(submission))
  const [previewError, setPreviewError] = useState('')
  const [zoom, setZoom] = useState(100)

  // OCR state
  const [ocrLoading, setOcrLoading] = useState(false)
  const [ocrAlert, setOcrAlert] = useState(null) // { type: 'success' | 'warning', text: string }

  // Form state
  const [namaKegiatan, setNamaKegiatan] = useState(submission?.namaKepanitiaan || submission?.namaPengajuan || '')
  const [jenisDokumen, setJenisDokumen] = useState(submission?.jenisDokumen || 'SK')
  const [nomorSk, setNomorSk] = useState('')
  const [konsideran, setKonsideran] = useState(submission?.konsideran || '')
  const [periodeMulai, setPeriodeMulai] = useState(submission?.tanggalMulai || '')
  const [periodeSelesai, setPeriodeSelesai] = useState(submission?.tanggalSelesai || '')
  // Rows: [{ rowKey, idPengguna, peran, namaDiSk, matched }]
  const [memberRows, setMemberRows] = useState([])

  // Validation, Confirm Modal & Save state
  const [error, setError] = useState('')
  const [showConfirm, setShowConfirm] = useState(false)
  const [saving, setSaving] = useState(false)

  // 1. Load kandidat pegawai/dosen aktif
  useEffect(() => {
    let active = true
    fetchCalonAnggota(userId)
      .then((res) => {
        if (active) setCandidates(res.data || [])
      })
      .catch((err) => {
        if (active) setError(err.message)
      })
      .finally(() => {
        if (active) setLoadingCandidates(false)
      })
    return () => {
      active = false
    }
  }, [userId])

  // 2. Load Live Preview Dokumen via Blob URL terautentikasi jika pengajuan memiliki file
  useEffect(() => {
    if (!submission?.id || !submission?.skFilePath) {
      setLoadingPreview(false)
      return undefined
    }
    let active = true
    let createdUrl = ''
    setLoadingPreview(true)
    setPreviewError('')
    fetchPengajuanSkFileBlob(submission.id, userId)
      .then(({ blobUrl, contentType }) => {
        if (!active) {
          URL.revokeObjectURL(blobUrl)
          return
        }
        createdUrl = blobUrl
        setPreviewUrl(blobUrl)
        setPreviewMime(contentType || submission.skMimeType || 'application/pdf')
        setPreviewName(submission.skFileName || 'Dokumen SK')
      })
      .catch((err) => {
        if (active) setPreviewError(err.message || 'Gagal memuat preview dokumen SK.')
      })
      .finally(() => {
        if (active) setLoadingPreview(false)
      })
    return () => {
      active = false
      if (createdUrl) URL.revokeObjectURL(createdUrl)
    }
  }, [submission?.id, submission?.skFileName, submission?.skMimeType, userId])

  // 3. Jalankan OCR Gemini otomatis saat modal dibuka dari pengajuan SK Dekan
  async function executeOcr({ targetSubmissionId = null, targetFile = null } = {}) {
    setOcrLoading(true)
    setOcrAlert(null)
    setError('')
    try {
      const res = await runOcrSk(userId, {
        submissionId: targetSubmissionId,
        file: targetFile,
      })
      if (!res.success || !res.data) {
        setOcrAlert({
          type: 'warning',
          text:
            res.message ||
            'Ekstraksi OCR otomatis gagal, silakan isi form secara manual sambil melihat preview SK.',
        })
        return
      }

      const d = res.data
      if (d.jenis_dokumen) setJenisDokumen(d.jenis_dokumen)
      if (d.nama_kepanitiaan) setNamaKegiatan(d.nama_kepanitiaan)
      if (d.nomor_dokumen || d.nomor_sk) setNomorSk(d.nomor_dokumen || d.nomor_sk)
      if (d.konsideran) setKonsideran(d.konsideran)
      if (d.tanggal_mulai) setPeriodeMulai(d.tanggal_mulai)
      if (d.tanggal_selesai) setPeriodeSelesai(d.tanggal_selesai)

      if (Array.isArray(d.anggota) && d.anggota.length > 0) {
        const mapped = d.anggota.map((m, idx) => ({
          rowKey: `${Date.now()}-${idx}`,
          idPengguna: m.matched && m.matched_user_id ? String(m.matched_user_id) : '',
          peran: PERAN_LIST.includes(m.jabatan_kepanitiaan) ? m.jabatan_kepanitiaan : 'Anggota',
          namaDiSk: m.nama_di_sk || m.nama_tanpa_gelar || '',
          matched: Boolean(m.matched),
        }))
        setMemberRows(mapped)
      }

      const unmatchedCount = (d.anggota || []).filter((m) => !m.matched).length
      setOcrAlert({
        type: unmatchedCount > 0 ? 'warning' : 'success',
        text:
          unmatchedCount > 0
            ? `Ditemukan ${(d.anggota || []).length} anggota (${unmatchedCount} perlu dipilih manual). Silakan lakukan cross-check dengan preview SK.`
            : `Berhasil mengekstrak Nama Kepanitiaan, Nomor SK, dan ${(d.anggota || []).length} anggota. Silakan cross-check sebelum menyimpan.`,
      })
    } finally {
      setOcrLoading(false)
    }
  }

  useEffect(() => {
    if (submission?.id && submission?.skFilePath) {
      executeOcr({ targetSubmissionId: submission.id })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submission?.id, submission?.skFilePath])

  // Handler unggah SK langsung oleh Superadmin (tanpa pengajuan Dekan)
  function handleSelectLocalSk(file) {
    if (!file) return
    if (!/\.(pdf|jpg|jpeg|png)$/i.test(file.name || '')) {
      setError('Format file SK harus PDF, JPG, atau PNG.')
      return
    }
    if (file.size > MAX_SK_BYTES) {
      setError('Ukuran file SK maksimal 10 MB.')
      return
    }
    if (previewUrl && localFile) {
      URL.revokeObjectURL(previewUrl)
    }
    const url = URL.createObjectURL(file)
    setLocalFile(file)
    setPreviewUrl(url)
    setPreviewMime(file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'))
    setPreviewName(file.name)
    setPreviewError('')
    setZoom(100)
    executeOcr({ targetFile: file })
  }

  function addEmptyMemberRow() {
    setMemberRows((prev) => [
      ...prev,
      {
        rowKey: `${Date.now()}-${Math.random()}`,
        idPengguna: '',
        peran: 'Anggota',
        namaDiSk: '',
        matched: true,
      },
    ])
  }

  function updateMemberRow(rowKey, patch) {
    setMemberRows((prev) => {
      if (patch.idPengguna) {
        const duplicate = prev.some(
          (r) => r.rowKey !== rowKey && String(r.idPengguna) === String(patch.idPengguna)
        )
        if (duplicate) {
          setError('Pegawai tersebut sudah dipilih pada baris anggota lain.')
          return prev
        }
        setError('')
      }
      return prev.map((row) =>
        row.rowKey === rowKey
          ? {
              ...row,
              ...patch,
              ...(patch.idPengguna !== undefined ? { matched: Boolean(patch.idPengguna) } : {}),
            }
          : row
      )
    })
  }

  function removeMemberRow(rowKey) {
    setMemberRows((prev) => prev.filter((row) => row.rowKey !== rowKey))
  }

  // Validasi Tahap 5 (#23 & #26) sebelum membuka Pop-up Konfirmasi (#25)
  function handleRequestConfirm(e) {
    e.preventDefault()
    setError('')

    if (!namaKegiatan.trim()) {
      setError('Nama kepanitiaan wajib diisi.')
      return
    }
    if (!periodeMulai || !periodeSelesai) {
      setError('Periode mulai dan periode selesai wajib diisi.')
      return
    }
    // FR-01 (#23): Tanggal mulai tidak boleh sebelum hari ini
    if (periodeMulai < minStartDate) {
      setError('Tanggal mulai kepanitiaan tidak boleh sebelum tanggal hari ini.')
      return
    }
    if (periodeSelesai < periodeMulai) {
      setError('Periode selesai tidak boleh lebih awal dari periode mulai.')
      return
    }

    if (memberRows.length === 0) {
      setError('Tambahkan minimal satu Ketua dan satu Anggota kepanitiaan.')
      return
    }

    const unresolved = memberRows.filter((r) => !r.idPengguna)
    if (unresolved.length > 0) {
      setError(`Masih ada ${unresolved.length} baris anggota yang belum dipilih akun pegawainya.`)
      return
    }

    const ids = memberRows.map((r) => Number(r.idPengguna))
    if (new Set(ids).size !== ids.length) {
      setError('Satu pegawai tidak boleh dipilih lebih dari satu kali dalam kepanitiaan yang sama.')
      return
    }

    // Struktur fleksibel — wajib tepat 1 Ketua & minimal 1 Anggota; Wakil Ketua/Sekretaris/Bendahara opsional (maksimal 1 masing-masing)
    if (memberRows.filter((r) => r.peran === 'Ketua').length !== 1) {
      setError('Kepanitiaan harus memiliki tepat satu Ketua.')
      return
    }
    for (const optRole of ['Wakil Ketua', 'Sekretaris', 'Bendahara']) {
      if (memberRows.filter((r) => r.peran === optRole).length > 1) {
        setError(`Kepanitiaan maksimal memiliki satu ${optRole}.`)
        return
      }
    }
    if (!memberRows.some((r) => r.peran === 'Anggota')) {
      setError('Kepanitiaan harus memiliki minimal satu Anggota.')
      return
    }

    setShowConfirm(true)
  }

  async function handleFinalSave() {
    setSaving(true)
    setError('')
    try {
      const payload = {
        idPengguna: userId,
        namaKegiatan: namaKegiatan.trim(),
        jenisDokumen,
        nomorSk: nomorSk.trim(),
        nomorDokumen: nomorSk.trim(),
        dasarPenugasan: nomorSk.trim(),
        konsideran: konsideran.trim(),
        periodeMulai,
        periodeSelesai,
        anggota: memberRows.map((r) => ({
          idPengguna: Number(r.idPengguna),
          peran: r.peran,
        })),
      }
      if (submission?.id) {
        payload.submissionId = submission.id
      } else if (localFile && localFile.name.toLowerCase().endsWith('.pdf')) {
        payload.berkasNama = localFile.name
        payload.berkasDataBase64 = await fileToBase64(localFile)
      }

      await createKepanitiaan(payload)
      setShowConfirm(false)
      onSaved?.()
    } catch (err) {
      setShowConfirm(false)
      setError(err.message || 'Gagal menyimpan kepanitiaan.')
    } finally {
      setSaving(false)
    }
  }

  const isPdf = previewMime.includes('pdf') || previewName.toLowerCase().endsWith('.pdf')
  const isImage = previewMime.startsWith('image/') || /\.(jpg|jpeg|png)$/i.test(previewName)

  const resolvedSummaryMembers = memberRows.map((row) => {
    const cand = candidates.find((c) => String(c.id) === String(row.idPengguna))
    return {
      ...row,
      nama: cand?.nama || row.namaDiSk || '—',
      jabatan: cand?.jabatan || '—',
    }
  })

  const inputClass =
    'w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:border-[#0F5132]'

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-2xl w-full max-w-7xl h-[92vh] shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-3.5 bg-[#0F5132] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-base truncate">
              {submission
                ? `Verifikasi & Proses SK Kepanitiaan (#SK-${submission.id})`
                : 'Tambah Kepanitiaan (Live Preview SK & AI OCR)'}
            </h3>
            <p className="text-[11px] text-emerald-100 truncate">
              {submission
                ? `Diajukan oleh ${submission.namaPengaju} · ${submission.skFileName}`
                : 'Unggah file SK di panel kiri untuk ekstraksi otomatis dengan Gemini AI OCR atau isi manual di panel kanan'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center text-lg font-bold cursor-pointer"
            aria-label="Tutup"
          >
            ×
          </button>
        </div>

        {/* Split-View Body (Kiri: Live Preview SK | Kanan: Form Hasil OCR) */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
          {/* PANEL KIRI: Live Preview SK */}
          <div className="lg:col-span-6 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-100 flex flex-col min-h-[280px] lg:min-h-0">
            <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="text-xs font-bold text-slate-800 truncate max-w-[260px]" title={previewName}>
                📄 Live Preview SK{previewName ? `: ${previewName}` : ''}
              </div>
              <div className="flex items-center gap-1.5">
                {!submission && (
                  <>
                    <input
                      id="admin-direct-sk"
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                      className="hidden"
                      onChange={(e) => {
                        handleSelectLocalSk(e.target.files?.[0])
                        e.target.value = ''
                      }}
                    />
                    <label
                      htmlFor="admin-direct-sk"
                      className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[#0F5132] text-[11px] font-bold hover:bg-emerald-100 cursor-pointer"
                    >
                      {previewUrl ? 'Ganti File SK' : '⇧ Unggah SK'}
                    </label>
                  </>
                )}
                {isImage && previewUrl && (
                  <div className="inline-flex items-center gap-1 bg-slate-100 rounded-lg px-1.5 py-0.5 text-[11px] font-bold text-slate-700">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(50, z - 20))}
                      className="px-1.5 hover:bg-white rounded cursor-pointer"
                    >
                      −
                    </button>
                    <span>{zoom}%</span>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(200, z + 20))}
                      className="px-1.5 hover:bg-white rounded cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                )}
                {previewUrl && (
                  <button
                    type="button"
                    onClick={() => window.open(previewUrl, '_blank', 'noopener,noreferrer')}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px] font-bold hover:bg-slate-50 cursor-pointer"
                  >
                    ↗ Tab Baru
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-auto flex items-center justify-center p-2">
              {loadingPreview ? (
                <div className="text-xs text-slate-500 font-medium">Memuat Live Preview dokumen SK...</div>
              ) : previewError ? (
                <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 max-w-md text-center">
                  ⚠️ {previewError}
                </div>
              ) : previewUrl ? (
                isPdf ? (
                  <iframe
                    src={previewUrl}
                    title={`Live Preview ${previewName}`}
                    className="w-full h-full min-h-[420px] rounded-lg border border-slate-200 bg-white"
                  />
                ) : isImage ? (
                  <div className="overflow-auto w-full h-full flex items-center justify-center p-2">
                    <img
                      src={previewUrl}
                      alt={previewName}
                      style={{ width: `${zoom}%`, maxWidth: 'none' }}
                      className="rounded-lg shadow-sm bg-white object-contain transition-all"
                    />
                  </div>
                ) : (
                  <div className="text-xs text-slate-500">Preview tidak didukung untuk format file ini.</div>
                )
              ) : (
                <label
                  htmlFor="admin-direct-sk"
                  className="cursor-pointer flex flex-col items-center justify-center gap-2 p-8 rounded-2xl border-2 border-dashed border-slate-300 bg-white/80 hover:border-[#0F5132] text-center max-w-sm"
                >
                  <div className="w-12 h-12 rounded-full bg-emerald-100 text-[#0F5132] flex items-center justify-center text-xl">
                    📄
                  </div>
                  <div className="text-xs font-bold text-slate-800">
                    Unggah File SK untuk Live Preview &amp; Auto-OCR
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Format PDF, JPG, atau PNG (maks. 10 MB). Atau langsung isi form secara manual di sebelah kanan.
                  </div>
                </label>
              )}
            </div>
          </div>

          {/* PANEL KANAN: Form Data Kepanitiaan */}
          <form onSubmit={handleRequestConfirm} className="lg:col-span-6 flex flex-col min-h-0 bg-white">
            {(submission?.id || localFile) && (
              <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={ocrLoading}
                  onClick={() =>
                    executeOcr(
                      submission?.id ? { targetSubmissionId: submission.id } : { targetFile: localFile }
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[#0F5132] hover:bg-emerald-100 text-[11px] font-bold disabled:opacity-60 cursor-pointer"
                >
                  {ocrLoading ? '⏳ Memindai SK...' : '🔄 Scan Ulang File'}
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {submission?.catatanDekan && (
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs">
                  <strong>Catatan Dekan:</strong> {submission.catatanDekan}
                </div>
              )}

              {ocrLoading && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0F5132] font-semibold flex items-center gap-2.5">
                  <span className="inline-block w-4 h-4 border-2 border-[#0F5132] border-t-transparent rounded-full animate-spin" />
                  <span>Sedang memindai dokumen SK...</span>
                </div>
              )}

              {ocrAlert && !ocrLoading && (
                <div
                  className={`p-3 rounded-xl border text-xs font-medium ${
                    ocrAlert.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  {ocrAlert.type === 'success' ? '✓ ' : '⚠️ '}
                  {ocrAlert.text}
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 font-semibold">
                  ⚠️ {error}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Nama Kepanitiaan *</label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={namaKegiatan}
                  onChange={(e) => setNamaKegiatan(e.target.value)}
                  placeholder="Contoh: Panitia Pelaksana Seminar Nasional Teknologi Informasi 2026"
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jenis Dokumen *</label>
                  <select
                    value={jenisDokumen}
                    onChange={(e) => setJenisDokumen(e.target.value)}
                    className={`${inputClass} bg-white`}
                  >
                    <option value="SK">SK</option>
                    <option value="Surat Tugas">Surat Tugas</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Nomor Dokumen (SK / Surat Tugas)</label>
                  <input
                    type="text"
                    maxLength={150}
                    value={nomorSk}
                    onChange={(e) => setNomorSk(e.target.value)}
                    placeholder="Contoh: 123/UN16.15.D/KPT/2026"
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Catatan Konsideran</label>
                <textarea
                  rows={2}
                  value={konsideran}
                  onChange={(e) => setKonsideran(e.target.value)}
                  placeholder="Dasar pertimbangan / rujukan surat atau rapat (opsional)..."
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Periode Mulai *</label>
                  <input
                    type="date"
                    required
                    min={minStartDate}
                    value={periodeMulai}
                    onChange={(e) => setPeriodeMulai(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Periode Selesai *</label>
                  <input
                    type="date"
                    required
                    min={periodeMulai || minStartDate}
                    value={periodeSelesai}
                    onChange={(e) => setPeriodeSelesai(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Struktur Anggota Dinamis & Hasil Auto-Matching */}
              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-800">
                      Struktur Anggota Kepanitiaan * ({memberRows.length})
                    </div>
                    <p className="text-[10.5px] text-slate-500">
                      Wajib: 1 Ketua &amp; minimal 1 Anggota. Wakil Ketua, Sekretaris, dan Bendahara opsional.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addEmptyMemberRow}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[#0F5132] hover:bg-emerald-100 text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    + Tambah Baris
                  </button>
                </div>

                {memberRows.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-center text-slate-400">
                    Belum ada baris anggota. Klik <strong>+ Tambah Baris</strong> atau jalankan <strong>Scan OCR</strong>.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {memberRows.map((row, idx) => {
                      const needsManual = !row.idPengguna
                      return (
                        <div
                          key={row.rowKey}
                          className={`p-2.5 rounded-xl border space-y-1.5 ${
                            needsManual
                              ? 'bg-amber-50/70 border-amber-300'
                              : 'bg-slate-50/70 border-slate-200'
                          }`}
                        >
                          {row.namaDiSk && (
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px]">
                              <span className="text-slate-600">
                                <strong>Teks di SK #{idx + 1}:</strong> {row.namaDiSk}
                              </span>
                              {needsManual ? (
                                <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 font-bold">
                                  ⚠️ Perlu dipilih manual
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                                  ✓ Cocok
                                </span>
                              )}
                            </div>
                          )}

                          <div className="grid grid-cols-12 gap-2 items-center">
                            {(() => {
                              const usedByOtherRows = new Set(
                                memberRows
                                  .filter((r) => r.rowKey !== row.rowKey && r.idPengguna)
                                  .map((r) => String(r.idPengguna))
                              )
                              const rowCandidates = candidates.filter(
                                (c) => String(c.id) === String(row.idPengguna) || !usedByOtherRows.has(String(c.id))
                              )
                              const usedUniqueRolesElsewhere = new Set(
                                memberRows
                                  .filter((r) => r.rowKey !== row.rowKey && r.peran !== 'Anggota')
                                  .map((r) => r.peran)
                              )
                              return (
                                <>
                                  <select
                                    value={row.idPengguna}
                                    disabled={loadingCandidates}
                                    onChange={(e) => updateMemberRow(row.rowKey, { idPengguna: e.target.value })}
                                    className={`${inputClass} col-span-7`}
                                  >
                                    <option value="">
                                      {loadingCandidates ? 'Memuat pegawai...' : '-- Pilih Pegawai / Dosen --'}
                                    </option>
                                    {rowCandidates.map((c) => (
                                      <option key={c.id} value={c.id}>
                                        {c.nama} — {c.jabatan}
                                      </option>
                                    ))}
                                  </select>

                                  <select
                                    value={row.peran}
                                    onChange={(e) => updateMemberRow(row.rowKey, { peran: e.target.value })}
                                    className={`${inputClass} col-span-4`}
                                  >
                                    {PERAN_LIST.filter(
                                      (p) => p === 'Anggota' || p === row.peran || !usedUniqueRolesElsewhere.has(p)
                                    ).map((p) => (
                                      <option key={p} value={p}>
                                        {p}
                                      </option>
                                    ))}
                                  </select>
                                </>
                              )
                            })()}

                            <button
                              type="button"
                              onClick={() => removeMemberRow(row.rowKey)}
                              title="Hapus baris anggota"
                              className="col-span-1 h-8 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 font-bold cursor-pointer"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Footer Actions */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving || ocrLoading}
                className="px-5 py-2 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                Simpan Kepanitiaan
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* FR-03 (#25): Pop-up Konfirmasi Cross-Check Sebelum Simpan Final */}
      {showConfirm && (
        <div className="fixed inset-0 z-[60] bg-slate-900/65 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-[#0F5132] text-white">
              <h4 className="font-bold text-base">Konfirmasi Penyimpanan Kepanitiaan</h4>
              <p className="text-[11px] text-emerald-100 mt-0.5">
                Pastikan seluruh data hasil cross-check SK berikut sudah sesuai sebelum disimpan permanen.
              </p>
            </div>

            <div className="p-6 space-y-4 text-xs max-h-[65vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Nama Kepanitiaan</span>
                  <div className="font-bold text-slate-900 text-sm mt-0.5">{namaKegiatan}</div>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400">Nomor SK</span>
                  <div className="font-bold text-slate-800 mt-0.5">{nomorSk || '—'}</div>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400">Periode</span>
                  <div className="font-bold text-slate-800 mt-0.5">
                    {periodeMulai} s.d. {periodeSelesai}
                  </div>
                </div>
              </div>

              <div>
                <div className="font-bold text-slate-800 mb-2">
                  Daftar Anggota Kepanitiaan ({resolvedSummaryMembers.length})
                </div>
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10.5px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">No</th>
                        <th className="px-3 py-2">Nama Pegawai / Dosen</th>
                        <th className="px-3 py-2">Peran</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {resolvedSummaryMembers.map((m, idx) => (
                        <tr key={m.rowKey}>
                          <td className="px-3 py-2 text-slate-400 font-semibold">{idx + 1}</td>
                          <td className="px-3 py-2">
                            <div className="font-bold text-slate-900">{m.nama}</div>
                            <div className="text-[10px] text-slate-500">{m.jabatan}</div>
                          </td>
                          <td className="px-3 py-2 font-bold text-[#0F5132]">{m.peran}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowConfirm(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Periksa Kembali
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleFinalSave}
                className="px-5 py-2 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Ya, Data Sudah Sesuai & Simpan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

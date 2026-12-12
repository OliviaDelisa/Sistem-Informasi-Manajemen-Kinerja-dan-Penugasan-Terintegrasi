import { useMemo, useState } from 'react'
import { submitPengajuanSk, updatePengajuanSk } from '../services/kepanitiaanApi'

const MAX_SK_BYTES = 10 * 1024 * 1024
const ALLOWED_EXT = /\.(pdf|jpg|jpeg|png)$/i
const JENIS_DOKUMEN_OPTIONS = ['SK', 'Surat Tugas', 'Lainnya']

function todayLocalWib() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function formatSize(bytes) {
  if (!bytes) return '0 KB'
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/**
 * FR-01 & FR-02 (Tahap 7D): Modal Pengajuan Kepanitiaan Dekan -> Kepala Kantor
 * - Mendukung Jenis Dokumen: SK, Surat Tugas, Lainnya
 * - File dokumen bersifat OPSIONAL (bisa langsung kirim Nama + Konsideran ke Kepala Kantor)
 */
export default function BuatPengajuanSkModal({
  userId,
  editSubmission = null,
  onClose,
  onSubmitted,
}) {
  const isEditMode = Boolean(editSubmission?.id)
  const minDate = useMemo(todayLocalWib, [])
  const [namaKepanitiaan, setNamaKepanitiaan] = useState(editSubmission?.namaKepanitiaan || editSubmission?.namaPengajuan || '')
  const [jenisDokumen, setJenisDokumen] = useState(editSubmission?.jenisDokumen || 'SK')
  const [konsideran, setKonsideran] = useState(editSubmission?.konsideran || '')
  const [tanggalMulai, setTanggalMulai] = useState(editSubmission?.tanggalMulai || '')
  const [tanggalSelesai, setTanggalSelesai] = useState(editSubmission?.tanggalSelesai || '')
  const [file, setFile] = useState(null)
  const [catatan, setCatatan] = useState(editSubmission?.catatanDekan || '')
  const [isDragging, setIsDragging] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  function handleSelectFile(picked) {
    if (!picked) return
    if (!ALLOWED_EXT.test(picked.name || '')) {
      setError('Format dokumen harus berupa PDF, JPG, JPEG, atau PNG.')
      return
    }
    if (picked.size > MAX_SK_BYTES) {
      setError('Ukuran file dokumen maksimal 10 MB.')
      return
    }
    setError('')
    setFile(picked)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (!isEditMode && !namaKepanitiaan.trim() && !file) {
      setError('Isi Nama Kepanitiaan atau unggah file dokumen terlebih dahulu.')
      return
    }
    if (tanggalMulai && tanggalMulai < minDate) {
      setError('Tanggal mulai kepanitiaan tidak boleh sebelum tanggal hari ini.')
      return
    }
    if (tanggalMulai && tanggalSelesai && tanggalSelesai < tanggalMulai) {
      setError('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.')
      return
    }
    setSubmitting(true)
    try {
      if (isEditMode) {
        await updatePengajuanSk(editSubmission.id, userId, {
          file,
          catatanDekan: catatan.trim(),
        })
      } else {
        await submitPengajuanSk(userId, file, {
          namaKepanitiaan: namaKepanitiaan.trim(),
          jenisDokumen,
          konsideran: konsideran.trim(),
          tanggalMulai,
          tanggalSelesai,
          catatanDekan: catatan.trim(),
        })
      }
      onSubmitted?.(isEditMode)
    } catch (err) {
      setError(err.message || 'Gagal menyimpan pengajuan kepanitiaan.')
    } finally {
      setSubmitting(false)
    }
  }

  const currentFileName = file ? file.name : editSubmission?.skFileName || ''
  const currentFileSize = file ? file.size : editSubmission?.skFileSize || 0

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl w-full max-w-xl shadow-2xl border border-slate-200 overflow-hidden my-auto max-h-[92vh] flex flex-col"
      >
        <div className="px-6 py-4 bg-[#0F5132] text-white flex items-center justify-between shrink-0">
          <div>
            <h3 className="font-bold text-base">
              {isEditMode ? 'Edit Pengajuan Kepanitiaan' : 'Ajukan / Buat Kepanitiaan'}
            </h3>
            <p className="text-[11px] text-emerald-100 mt-0.5">
              {isEditMode
                ? 'Perbarui file dokumen atau catatan pengajuan kepanitiaan'
                : 'Kirim permintaan kepanitiaan ke Kepala Kantor untuk penyusunan anggota'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="text-xl font-bold px-1 cursor-pointer"
            aria-label="Tutup"
          >
            ×
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs overflow-y-auto">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 font-medium">
              ⚠️ {error}
            </div>
          )}

          {!isEditMode && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Nama / Tujuan Kepanitiaan
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={namaKepanitiaan}
                    onChange={(e) => setNamaKepanitiaan(e.target.value)}
                    placeholder="Contoh: Panitia Pelaksana Seminar Nasional FTI 2026"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F5132]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Jenis Dokumen
                  </label>
                  <select
                    value={jenisDokumen}
                    onChange={(e) => setJenisDokumen(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0F5132]"
                  >
                    {JENIS_DOKUMEN_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Periode Mulai <span className="font-normal text-slate-400">(opsional)</span>
                  </label>
                  <input
                    type="date"
                    min={minDate}
                    value={tanggalMulai}
                    onChange={(e) => setTanggalMulai(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F5132]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Periode Selesai <span className="font-normal text-slate-400">(opsional)</span>
                  </label>
                  <input
                    type="date"
                    min={tanggalMulai || minDate}
                    value={tanggalSelesai}
                    onChange={(e) => setTanggalSelesai(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F5132]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Catatan Konsideran <span className="font-normal text-slate-400">(dasar pertimbangan / rujukan rapat)</span>
                </label>
                <textarea
                  rows={2}
                  value={konsideran}
                  onChange={(e) => setKonsideran(e.target.value)}
                  placeholder="Contoh: Menindaklanjuti hasil rapat pimpinan FTI mengenai pembentukan tim kerja..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F5132]"
                />
              </div>
            </>
          )}

          <div>
            <label className="block font-bold text-slate-700 mb-1.5">
              Dokumen Pendukung (SK / Surat Tugas / Lainnya) <span className="font-normal text-slate-400">(Opsional — PDF/JPG/PNG maks. 10 MB)</span>
            </label>
            <input
              id="dekan-upload-sk"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              className="hidden"
              onChange={(e) => {
                handleSelectFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            {currentFileName ? (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white border border-emerald-200 text-[10px] font-black text-[#0F5132]">
                  {/\.pdf$/i.test(currentFileName) ? 'PDF' : 'IMG'}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-slate-800" title={currentFileName}>{currentFileName}</div>
                  {currentFileSize > 0 && <div className="text-[11px] text-slate-500">{formatSize(currentFileSize)}</div>}
                </div>
                <label htmlFor="dekan-upload-sk" className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50">Ganti</label>
                {file && (
                  <button type="button" onClick={() => setFile(null)} className="rounded-lg px-2 py-1.5 font-semibold text-red-600 hover:bg-red-50 cursor-pointer">Hapus</button>
                )}
              </div>
            ) : (
              <label
                htmlFor="dekan-upload-sk"
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => { e.preventDefault(); setIsDragging(false); handleSelectFile(e.dataTransfer.files?.[0]) }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors ${
                  isDragging ? 'border-[#0F5132] bg-emerald-50' : 'border-slate-300 bg-slate-50 hover:border-[#0F5132]/60'
                }`}
              >
                <div className="text-slate-700">
                  <span className="font-bold">Tarik dokumen ke sini</span> atau <span className="font-bold text-[#0F5132] underline">pilih file</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">Opsional — boleh dikosongkan bila dokumen diterbitkan setelah anggota disusun</div>
              </label>
            )}
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Catatan Tambahan untuk Kepala Kantor <span className="font-normal text-slate-400">(opsional)</span>
            </label>
            <textarea
              rows={2}
              maxLength={500}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Arahan singkat untuk Kepala Kantor..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F5132]"
            />
          </div>
        </div>

        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            {submitting
              ? 'Mengirim...'
              : isEditMode
                ? 'Simpan Perubahan'
                : 'Kirim ke Kepala Kantor'}
          </button>
        </div>
      </form>
    </div>
  )
}

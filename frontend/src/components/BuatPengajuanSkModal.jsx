import { useState } from 'react'
import { submitPengajuanSk, updatePengajuanSk } from '../services/kepanitiaanApi'

const MAX_SK_BYTES = 10 * 1024 * 1024
const ALLOWED_EXT = /\.(pdf|jpg|jpeg|png)$/i

function formatSize(bytes) {
  if (!bytes) return '0 KB'
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/**
 * FR-01 (#51): Modal Upload & Edit File SK Kepanitiaan oleh Dekan ke antrean Superadmin.
 * - Mode Buat Baru: file wajib diunggah
 * - Mode Edit (`editSubmission`): dapat mengganti file SK (opsional) dan/atau mengubah catatan
 */
export default function BuatPengajuanSkModal({
  userId,
  editSubmission = null,
  onClose,
  onSubmitted,
}) {
  const isEditMode = Boolean(editSubmission?.id)
  const [file, setFile] = useState(null)
  const [catatan, setCatatan] = useState(editSubmission?.catatanDekan || '')
  const [isDragging, setIsDragging] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  function handleSelectFile(picked) {
    if (!picked) return
    if (!ALLOWED_EXT.test(picked.name || '')) {
      setError('Format file SK harus berupa PDF, JPG, JPEG, atau PNG.')
      return
    }
    if (picked.size > MAX_SK_BYTES) {
      setError('Ukuran file SK maksimal 10 MB.')
      return
    }
    setError('')
    setFile(picked)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (!isEditMode && !file) {
      setError('Silakan pilih file SK Kepanitiaan terlebih dahulu.')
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
        await submitPengajuanSk(userId, file, catatan.trim())
      }
      onSubmitted?.(isEditMode)
    } catch (err) {
      setError(err.message || 'Gagal menyimpan pengajuan SK.')
    } finally {
      setSubmitting(false)
    }
  }

  const currentFileName = file ? file.name : editSubmission?.skFileName || ''
  const currentFileSize = file ? file.size : editSubmission?.skFileSize || 0

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl w-full max-w-lg shadow-2xl border border-slate-200 overflow-hidden"
      >
        <div className="px-6 py-4 bg-[#0F5132] text-white flex items-center justify-between">
          <div>
            <h3 className="font-bold text-base">
              {isEditMode ? 'Edit Pengajuan SK Kepanitiaan' : 'Buat Kepanitiaan (Unggah SK)'}
            </h3>
            <p className="text-[11px] text-emerald-100 mt-0.5">
              {isEditMode
                ? 'Ganti file SK atau perbarui catatan sebelum diverifikasi Superadmin'
                : 'Unggah file SK Kepanitiaan untuk diverifikasi & diproses oleh Superadmin'}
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

        <div className="p-6 space-y-4 text-xs">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 font-medium">
              ⚠️ {error}
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 mb-1.5">
              File Surat Keputusan (SK) Kepanitiaan {isEditMode ? '(Opsional ganti file)' : '*'}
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
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white border border-emerald-200 text-[10px] font-black text-[#0F5132]">
                  {currentFileName.toLowerCase().endsWith('.pdf') ? 'PDF' : 'IMG'}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold text-slate-900" title={currentFileName}>
                    {currentFileName}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {currentFileSize ? formatSize(currentFileSize) : ''}
                    {isEditMode && !file ? ' · File saat ini' : isEditMode && file ? ' · File pengganti baru' : ''}
                  </div>
                </div>
                <label
                  htmlFor="dekan-upload-sk"
                  className="cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Ganti
                </label>
                {file && (
                  <button
                    type="button"
                    onClick={() => setFile(null)}
                    className="rounded-lg px-2 py-1.5 font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    {isEditMode ? 'Batal Ganti' : 'Hapus'}
                  </button>
                )}
              </div>
            ) : (
              <label
                htmlFor="dekan-upload-sk"
                onDragOver={(e) => {
                  e.preventDefault()
                  setIsDragging(true)
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setIsDragging(false)
                  handleSelectFile(e.dataTransfer.files?.[0])
                }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors ${
                  isDragging
                    ? 'border-[#0F5132] bg-emerald-50'
                    : 'border-slate-300 bg-slate-50 hover:border-[#0F5132]/60 hover:bg-emerald-50/40'
                }`}
              >
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-xl text-[#0F5132]">
                  ⇧
                </div>
                <div className="text-slate-700">
                  <span className="font-bold">Tarik file SK ke sini</span> atau{' '}
                  <span className="font-bold text-[#0F5132] underline">pilih file</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  Format PDF, JPG, JPEG, atau PNG · Maksimal 10 MB
                </div>
              </label>
            )}
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Catatan untuk Superadmin <span className="font-normal text-slate-400">(opsional)</span>
            </label>
            <textarea
              rows={3}
              maxLength={500}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Contoh: Mohon segera diproses untuk kegiatan seminar bulan depan."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-[#0F5132]"
            />
          </div>
        </div>

        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={submitting || (!isEditMode && !file)}
            className="px-5 py-2 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            {submitting
              ? 'Menyimpan...'
              : isEditMode
              ? 'Simpan Perubahan'
              : 'Kirim ke Superadmin'}
          </button>
        </div>
      </form>
    </div>
  )
}

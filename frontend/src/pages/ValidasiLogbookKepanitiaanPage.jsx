import { useCallback, useEffect, useState } from 'react'
import { API_BASE_URL } from '../services/apiConfig'
import { useNotification } from '../context/NotificationContext'
import {
  fetchCommitteeReviewQueue,
  fetchLogbookDetail,
  fetchMyCommitteeLogbooks,
  reviewSubordinateLogbook,
  uploadCommitteeEvidence,
} from '../services/logbookApi'

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']
const EXT_TO_MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' }
const MAX_BYTES = 5 * 1024 * 1024

const formatDate = (value) => {
  if (!value) return '—'
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })
}

function StatusBadge({ status }) {
  const map = {
    divalidasi: ['Tervalidasi', 'bg-emerald-50 text-[#0F5132] border-emerald-200'],
    perlu_revisi: ['Perlu Revisi', 'bg-rose-50 text-rose-700 border-rose-200'],
    dikembalikan: ['Ditolak', 'bg-rose-50 text-rose-700 border-rose-200'],
    diajukan: ['Menunggu Validasi', 'bg-amber-50 text-amber-700 border-amber-200'],
    direview: ['Direview', 'bg-sky-50 text-sky-700 border-sky-200'],
  }
  const [label, cls] = map[status] || ['Menunggu Validasi', 'bg-amber-50 text-amber-700 border-amber-200']
  return <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${cls}`}>{label}</span>
}

export default function ValidasiLogbookKepanitiaanPage({ user }) {
  const userId = user?.id ?? user?.id_pengguna
  const [activeTab, setActiveTab] = useState('saya')
  const [myData, setMyData] = useState({ isKetuaOfAny: false, committees: [] })
  const [selectedCommitteeId, setSelectedCommitteeId] = useState(null)
  const [reviewRows, setReviewRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [uploadingId, setUploadingId] = useState(null)

  // Modal detail & validasi Ketua Panitia
  const [selectedReview, setSelectedReview] = useState(null)
  const [detail, setDetail] = useState(null)
  const [saving, setSaving] = useState(false)
  const [showRevisionForm, setShowRevisionForm] = useState(false)
  const [aspekRevisi, setAspekRevisi] = useState('')
  const [catatanRevisi, setCatatanRevisi] = useState('')
  const [tenggatRevisi, setTenggatRevisi] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 3)
    return d.toISOString().slice(0, 10)
  })
  const [approvalNote, setApprovalNote] = useState('')

  const { showSuccess, showError, showWarning } = useNotification()

  const refresh = useCallback(async () => {
    if (!userId) return
    setLoading(true)
    setError('')
    try {
      const [mine, queue] = await Promise.all([
        fetchMyCommitteeLogbooks(userId),
        fetchCommitteeReviewQueue(userId).catch(() => []),
      ])
      setMyData(mine)
      setReviewRows(queue)
      if (mine.committees?.length > 0) {
        setSelectedCommitteeId((prev) =>
          mine.committees.some((c) => c.id_kepanitiaan === prev) ? prev : mine.committees[0].id_kepanitiaan
        )
      }
    } catch (err) {
      setError(err.message || 'Gagal memuat data logbook kepanitiaan.')
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    refresh()
  }, [refresh])

  async function handleUploadEvidence(item, event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const rawMime = String(file.type || '').toLowerCase().trim()
    const ext = String(file.name || '').split('.').pop()?.toLowerCase() || ''
    const resolvedMime =
      rawMime === 'image/jpg'
        ? 'image/jpeg'
        : ALLOWED_TYPES.includes(rawMime)
          ? rawMime
          : EXT_TO_MIME[ext] || ''
    if (!resolvedMime) {
      showWarning('Berkas bukti harus berupa JPG, PNG, WEBP, atau PDF.')
      return
    }
    if (file.size > MAX_BYTES) {
      showWarning('Ukuran berkas maksimal 5 MB.')
      return
    }

    setUploadingId(item.id)
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const result = String(reader.result || '')
          resolve(result.includes(',') ? result.split(',')[1] : result)
        }
        reader.onerror = () => reject(new Error('Gagal membaca file.'))
        reader.readAsDataURL(file)
      })
      const res = await uploadCommitteeEvidence(item.id, {
        idPengguna: userId,
        berkasNama: file.name,
        jenisBerkas: resolvedMime,
        berkasDataBase64: base64,
      })
      showSuccess(res.message || 'Bukti pendukung berhasil diunggah.', { title: 'Bukti Tersimpan' })
      await refresh()
    } catch (err) {
      showError(err.message || 'Gagal mengunggah bukti pendukung.')
    } finally {
      setUploadingId(null)
    }
  }

  async function openReviewDetail(row) {
    setSelectedReview(row)
    setDetail(null)
    setShowRevisionForm(false)
    setAspekRevisi('')
    setCatatanRevisi('')
    setApprovalNote('')
    try {
      const result = await fetchLogbookDetail(row.id, userId)
      setDetail(result.data)
    } catch (err) {
      showError(err.message || 'Gagal memuat detail logbook kepanitiaan.')
    }
  }

  async function handleDecide(action) {
    if (!selectedReview) return
    if (action === 'revisi') {
      if (!aspekRevisi.trim()) {
        showWarning('Aspek revisi wajib diisi secara manual.')
        return
      }
      if (catatanRevisi.trim().length < 5) {
        showWarning('Catatan revisi wajib diisi minimal 5 karakter.')
        return
      }
      if (!tenggatRevisi) {
        showWarning('Tenggat waktu revisi wajib diisi.')
        return
      }
    }

    setSaving(true)
    try {
      await reviewSubordinateLogbook(selectedReview.id, {
        idSupervisor: userId,
        action,
        komentar: action === 'revisi' ? catatanRevisi.trim() : approvalNote.trim(),
        catatanRevisi: action === 'revisi' ? catatanRevisi.trim() : undefined,
        aspekRevisi: action === 'revisi' ? aspekRevisi.trim() : undefined,
        tenggatRevisi: action === 'revisi' ? tenggatRevisi : undefined,
      })
      showSuccess(
        action === 'validasi'
          ? 'Logbook kepanitiaan anggota berhasil divalidasi.'
          : 'Permintaan revisi berhasil dikirim kepada anggota kepanitiaan.',
        { title: action === 'validasi' ? 'Logbook Tervalidasi' : 'Revisi Dikirim' }
      )
      setSelectedReview(null)
      setDetail(null)
      await refresh()
    } catch (err) {
      showError(err.message || 'Gagal memproses keputusan validasi.')
    } finally {
      setSaving(false)
    }
  }

  const selectedCommittee = (myData.committees || []).find((c) => c.id_kepanitiaan === selectedCommitteeId) || null
  const pendingReviewCount = reviewRows.filter((r) => ['diajukan', 'direview'].includes(r.status)).length

  return (
    <main data-work-page className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">Logbook Kepanitiaan</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Riwayat kegiatan kepanitiaan Anda{myData.isKetuaOfAny ? ' dan validasi logbook anggota sebagai Ketua Panitia' : ''}.
          </p>
        </div>

        {/* Tab Switcher: Tab Validasi Anggota hanya muncul untuk Ketua Panitia (#73) */}
        <div className="inline-flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200/80 shadow-2xs self-start">
          <button
            type="button"
            onClick={() => setActiveTab('saya')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'saya' ? 'bg-[#0F5132] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Logbook Kepanitiaan Saya
          </button>
          {myData.isKetuaOfAny && (
            <button
              type="button"
              onClick={() => setActiveTab('validasi')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'validasi' ? 'bg-[#0F5132] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Validasi Anggota (Ketua)</span>
              {pendingReviewCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                    activeTab === 'validasi' ? 'bg-white text-[#0F5132]' : 'bg-amber-400 text-slate-950'
                  }`}
                >
                  {pendingReviewCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {/* ================================================================ */}
      {/* TAB 1: LOGBOOK KEPANITIAAN SAYA (PER KEPANITIAAN) (#73 & #78)     */}
      {/* ================================================================ */}
      {activeTab === 'saya' && (
        loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-4 h-48 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            <div className="lg:col-span-8 h-64 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          </div>
        ) : myData.committees.length === 0 ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
            <h2 className="text-sm font-bold text-slate-800">Belum ada kepanitiaan aktif</h2>
            <p className="text-xs text-slate-500 mt-1">
              Kepanitiaan yang Anda ikuti akan tampil di sini beserta daftar tugas kepanitiaan yang telah diselesaikan.
            </p>
          </section>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Daftar Kepanitiaan (Kiri) */}
            <div className="lg:col-span-4 space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
                Daftar Kepanitiaan ({myData.committees.length})
              </div>
              {myData.committees.map((c) => {
                const isSelected = c.id_kepanitiaan === selectedCommitteeId
                return (
                  <button
                    key={c.id_kepanitiaan}
                    type="button"
                    onClick={() => setSelectedCommitteeId(c.id_kepanitiaan)}
                    className={`w-full text-left rounded-2xl border p-4 transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#0F5132] bg-emerald-50/55 shadow-sm'
                        : 'border-slate-200/80 bg-white hover:border-emerald-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-slate-900 text-xs leading-snug">{c.nama_kegiatan}</div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          c.peran === 'Ketua'
                            ? 'bg-[#0F5132] text-white border-[#0F5132]'
                            : 'bg-emerald-50 text-[#0F5132] border-emerald-200'
                        }`}
                      >
                        {c.peran}
                      </span>
                    </div>
                    {c.dasar_penugasan && (
                      <div className="text-[11px] text-slate-500 mt-1 truncate">SK: {c.dasar_penugasan}</div>
                    )}
                    <div className="text-[11px] text-slate-400 mt-1">
                      {formatDate(c.periode_mulai)} – {formatDate(c.periode_selesai)}
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-700">{c.totalItems} kegiatan</span>
                      <span className="font-bold text-[#0F5132]">{c.validatedItems} tervalidasi</span>
                    </div>
                  </button>
                )
              })}
            </div>

            {/* Detail Kegiatan Kepanitiaan Terpilih (Kanan) (#78) */}
            <div className="lg:col-span-8 rounded-2xl border border-slate-200/80 bg-white shadow-2xs overflow-hidden">
              {selectedCommittee ? (
                <>
                  <div className="px-5 py-4 border-b border-emerald-100 bg-emerald-50/45 flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-extrabold text-slate-900">{selectedCommittee.nama_kegiatan}</h2>
                        {selectedCommittee.status_kepanitiaan === 'selesai' && (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-bold">
                            Selesai
                          </span>
                        )}
                      </div>
                      <div className="text-[11.5px] text-slate-600 mt-0.5">
                        Peran: <strong className="text-[#0F5132]">{selectedCommittee.peran}</strong>
                        {selectedCommittee.dasar_penugasan ? ` · SK: ${selectedCommittee.dasar_penugasan}` : ''}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Ketua Panitia: <strong>{selectedCommittee.nama_ketua || '—'}</strong> · Periode{' '}
                        {formatDate(selectedCommittee.periode_mulai)} – {formatDate(selectedCommittee.periode_selesai)}
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-white border border-emerald-200 text-[#0F5132] text-[11px] font-bold">
                      {selectedCommittee.items.length} Kegiatan Tercatat
                    </span>
                  </div>

                  {selectedCommittee.status_kepanitiaan === 'selesai' && (
                    <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 text-[11.5px] text-slate-600 font-medium">
                      Kepanitiaan ini sudah ditutup. Seluruh logbook bersifat arsip dan tidak dapat diubah.
                    </div>
                  )}

                  {selectedCommittee.items.length === 0 ? (
                    <div className="p-10 text-center text-xs text-slate-500">
                      Belum ada kegiatan/tugas kepanitiaan tercatat. Selesaikan tugas kepanitiaan hingga progres 100% agar otomatis masuk ke sini.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {selectedCommittee.items.map((item) => {
                        const evidenceUrl = item.berkasId
                          ? `${API_BASE_URL}/logbook/${item.id}/bukti/${item.berkasId}?viewerId=${encodeURIComponent(userId)}`
                          : null
                        const isCommitteeClosed = selectedCommittee.status_kepanitiaan === 'selesai'
                        const canUpload = item.status !== 'divalidasi' && !isCommitteeClosed

                        return (
                          <article key={item.id} className="p-5 space-y-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="text-[11px] font-semibold text-slate-400">{item.tanggal}</div>
                                <h3 className="text-sm font-bold text-slate-900 mt-0.5">{item.judul}</h3>
                              </div>
                              <StatusBadge status={item.status} />
                            </div>

                            {item.uraian && item.uraian !== item.judul && (
                              <p className="text-xs text-slate-600 leading-relaxed">{item.uraian}</p>
                            )}

                            <div className="rounded-xl bg-slate-50/80 border border-slate-200/70 px-3.5 py-2.5 text-xs">
                              <span className="font-bold text-slate-500 uppercase text-[10px] block">Hasil / Realisasi</span>
                              <span className="text-slate-800">{item.hasil || 'Terlaksana (100%)'}</span>
                            </div>

                            {/* Catatan Revisi dari Ketua Panitia jika ada */}
                            {item.status === 'perlu_revisi' && item.catatanRevisi && (
                              <div className="rounded-xl border border-rose-200 bg-rose-50/75 p-3 text-xs text-rose-900">
                                <div className="font-bold text-rose-800">Catatan Revisi Ketua Panitia:</div>
                                {item.aspekRevisi && (
                                  <div className="text-[11px] mt-0.5">
                                    <strong>Aspek:</strong> {item.aspekRevisi}
                                  </div>
                                )}
                                <p className="mt-1">{item.catatanRevisi}</p>
                                {item.tenggatRevisi && (
                                  <div className="text-[11px] font-semibold text-rose-700 mt-1">
                                    Tenggat Revisi: {formatDate(item.tenggatRevisi)}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Bukti Pendukung & Unggah Menyusul (#73) */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <div className="text-xs">
                                {evidenceUrl ? (
                                  <a
                                    href={evidenceUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-bold text-[#0F5132] hover:underline"
                                  >
                                    📎 {item.berkasNama || 'Lihat Bukti Pendukung'}
                                  </a>
                                ) : (
                                  <span className="text-amber-700 font-semibold text-[11.5px]">
                                    Belum ada bukti pendukung
                                  </span>
                                )}
                              </div>

                              {canUpload && (
                                <label className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[#0F5132] text-[11px] font-bold cursor-pointer">
                                  <span>
                                    {uploadingId === item.id
                                      ? 'Mengunggah...'
                                      : item.status === 'perlu_revisi'
                                      ? 'Unggah Bukti & Kirim Ulang'
                                      : item.berkasId
                                      ? 'Ganti Bukti'
                                      : 'Unggah Bukti Menyusul'}
                                  </span>
                                  <input
                                    type="file"
                                    disabled={uploadingId === item.id}
                                    accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                                    onChange={(e) => handleUploadEvidence(item, e)}
                                    className="hidden"
                                  />
                                </label>
                              )}
                            </div>

                            {/* Cap Approval di bagian BAWAH kegiatan (bukan overlay foto) (#73) */}
                            {item.status === 'divalidasi' && (
                              <div className="mt-2 pt-2.5 border-t border-emerald-100 flex items-center justify-between rounded-xl bg-emerald-50/70 border border-emerald-200/80 px-3.5 py-2.5 text-xs">
                                <div>
                                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#0F5132]">
                                    APPROVED · TERVALIDASI KETUA PANITIA
                                  </div>
                                  <div className="text-[11.5px] font-bold text-slate-900 mt-0.5">
                                    {item.namaValidator || selectedCommittee.nama_ketua || 'Ketua Panitia'}
                                  </div>
                                  {item.waktuValidasi && (
                                    <div className="text-[10.5px] text-slate-500">{item.waktuValidasi}</div>
                                  )}
                                </div>
                                <span className="w-7 h-7 rounded-full bg-[#0F5132] text-white flex items-center justify-center font-bold text-xs shrink-0">
                                  ✓
                                </span>
                              </div>
                            )}
                          </article>
                        )
                      })}
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </div>
        )
      )}

      {/* ================================================================ */}
      {/* TAB 2: VALIDASI ANGGOTA KHUSUS KETUA PANITIA (#73)               */}
      {/* ================================================================ */}
      {activeTab === 'validasi' && myData.isKetuaOfAny && (
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-bold text-sm text-slate-800">
              Antrean &amp; Riwayat Validasi Anggota{' '}
              <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                {pendingReviewCount} menunggu
              </span>
            </h2>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-slate-500">Memuat antrean validasi...</div>
          ) : reviewRows.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Tidak ada logbook kepanitiaan anggota yang menunggu validasi Anda.
            </div>
          ) : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Daftar logbook kepanitiaan">
              <table className="w-full text-left text-xs max-sm:min-w-[600px]">
                <thead className="bg-emerald-50/85 text-[#0F5132] border-b border-emerald-200/80 text-[11px] font-bold uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3">Kepanitiaan / Kegiatan</th>
                    <th className="px-4 py-3">Anggota</th>
                    <th className="px-4 py-3">Peran</th>
                    <th className="px-4 py-3">Tanggal</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reviewRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{row.namaKepanitiaan}</div>
                        <div className="text-slate-500 mt-0.5 line-clamp-1">{row.judul}</div>
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-800">{row.namaPegawai}</td>
                      <td className="px-4 py-3 text-slate-600">{row.jabatanKepanitiaan}</td>
                      <td className="px-4 py-3 text-slate-600">{row.tanggal}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={row.status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openReviewDetail(row)}
                          className="rounded-lg bg-[#0F5132] hover:bg-[#146c43] px-3 py-1.5 font-bold text-white text-[11px] cursor-pointer"
                        >
                          Periksa
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Modal Detail & Validasi / Revisi Ketua Panitia */}
      {selectedReview && (
        <div
          className="work-modal fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) setSelectedReview(null)
          }}
        >
          <section className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-emerald-200/70">
            <header className="sticky top-0 bg-gradient-to-r from-[#0b3f22] to-[#0F5132] text-white px-5 py-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-bold text-base">Pemeriksaan Logbook Kepanitiaan</h2>
                <p className="mt-0.5 text-xs text-emerald-100">
                  {selectedReview.namaKepanitiaan} · {selectedReview.namaPegawai} ({selectedReview.jabatanKepanitiaan})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReview(null)}
                aria-label="Tutup"
                className="text-xl leading-none cursor-pointer"
              >
                ×
              </button>
            </header>

            {!detail ? (
              <div className="p-8 text-center text-xs text-slate-500">Memuat detail...</div>
            ) : (
              <div className="p-5 space-y-4 text-xs">
                <div className="grid sm:grid-cols-2 gap-3">
                  <Info label="Kepanitiaan" value={detail.logbook.nama_kepanitiaan || selectedReview.namaKepanitiaan} />
                  <Info label="Peran Anggota" value={detail.logbook.jabatan_kepanitiaan || selectedReview.jabatanKepanitiaan} />
                  <Info label="Tanggal Kegiatan" value={detail.logbook.tanggalFormatted} />
                  <Info label="Status" value={detail.logbook.statusLabel} />
                </div>

                <TextBlock label="Judul & Uraian Tugas" value={`${detail.logbook.judul || ''}\n${detail.logbook.uraian || ''}`.trim()} />
                <TextBlock label="Hasil / Realisasi" value={detail.logbook.hasil} />

                {/* Bukti Pendukung (tanpa overlay cap) */}
                <div>
                  <h3 className="mb-2 text-[11px] font-bold uppercase text-slate-500">Bukti Pendukung</h3>
                  {(detail.bukti || []).length ? (
                    <ul className="space-y-2">
                      {detail.bukti.map((file) => (
                        <li
                          key={file.id_bukti}
                          className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs"
                        >
                          <span className="truncate font-medium text-slate-800">{file.nama_berkas}</span>
                          <a
                            href={`${API_BASE_URL}/logbook/${selectedReview.id}/bukti/${file.id_bukti}?viewerId=${encodeURIComponent(userId)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 font-bold text-[#0F5132] hover:underline"
                          >
                            Lihat Bukti →
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-slate-500">Belum ada bukti pendukung diunggah.</p>
                  )}
                </div>

                {/* Cap Approval di bawah kegiatan jika sudah tervalidasi */}
                {detail.logbook.status === 'divalidasi' && (
                  <div className="rounded-xl border-2 border-[#0F5132]/35 bg-emerald-50/75 px-4 py-3 flex items-center justify-between">
                    <div>
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#0F5132]">
                        APPROVED · TERVALIDASI KETUA PANITIA
                      </div>
                      <div className="text-xs font-bold text-slate-900 mt-0.5">
                        {detail.riwayatValidasi?.[0]?.validator_nama || user?.name || 'Ketua Panitia'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {detail.riwayatValidasi?.[0]?.waktu_validasi || '—'}
                      </div>
                    </div>
                    <span className="w-8 h-8 rounded-full bg-[#0F5132] text-white flex items-center justify-center font-bold">
                      ✓
                    </span>
                  </div>
                )}

                {/* Form Validasi / Revisi Ketua Panitia (format manual + tenggat #69) */}
                {['diajukan', 'direview'].includes(detail.logbook.status) && (
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    {!showRevisionForm ? (
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700">
                          Catatan Evaluasi (opsional saat menyetujui)
                        </label>
                        <textarea
                          value={approvalNote}
                          onChange={(e) => setApprovalNote(e.target.value)}
                          rows={2}
                          placeholder="Tambahkan catatan evaluasi singkat bila perlu..."
                          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:border-[#0F5132]"
                        />
                      </div>
                    ) : (
                      <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 space-y-3">
                        <div className="text-xs font-bold text-rose-800">Form Permintaan Revisi</div>
                        <div className="grid sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Aspek Revisi (Input Manual) <span className="text-rose-600">*</span>
                            </label>
                            <input
                              type="text"
                              value={aspekRevisi}
                              onChange={(e) => setAspekRevisi(e.target.value)}
                              placeholder="Misal: Lampiran foto bukti kegiatan..."
                              maxLength={255}
                              className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-rose-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Tenggat Waktu Revisi <span className="text-rose-600">*</span>
                            </label>
                            <input
                              type="date"
                              value={tenggatRevisi}
                              onChange={(e) => setTenggatRevisi(e.target.value)}
                              min={new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}
                              className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-rose-500"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Catatan Revisi <span className="text-rose-600">*</span>
                          </label>
                          <textarea
                            rows={2}
                            value={catatanRevisi}
                            onChange={(e) => setCatatanRevisi(e.target.value)}
                            placeholder="Jelaskan perbaikan yang diperlukan..."
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:outline-none focus:border-rose-500"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setSelectedReview(null)}
                        className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Tutup
                      </button>
                      {showRevisionForm ? (
                        <>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => setShowRevisionForm(false)}
                            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
                          >
                            Batal Revisi
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleDecide('revisi')}
                            className="rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
                          >
                            {saving ? 'Mengirim...' : 'Kirim Permintaan Revisi'}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => setShowRevisionForm(true)}
                            className="rounded-xl border border-rose-300 bg-white hover:bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700 cursor-pointer"
                          >
                            Minta Revisi
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleDecide('validasi')}
                            className="rounded-xl bg-[#0F5132] hover:bg-[#146c43] px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
                          >
                            {saving ? 'Memproses...' : '✓ Validasi / Setujui'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  )
}

function Info({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="text-[10px] font-bold uppercase text-slate-500">{label}</div>
      <div className="mt-1 font-semibold text-slate-800">{value || '—'}</div>
    </div>
  )
}

function TextBlock({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <h3 className="mb-1 text-[11px] font-bold uppercase text-slate-500">{label}</h3>
      <p className="whitespace-pre-wrap text-xs text-slate-800 leading-relaxed">{value || '—'}</p>
    </div>
  )
}

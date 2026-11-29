import { useCallback, useEffect, useState } from 'react'
import {
  fetchBerkasSayaBlob,
  fetchDetailSaya,
  fetchKepanitiaanSaya,
  responKepanitiaan,
} from '../services/kepanitiaanApi'
import TugasKepanitiaan from '../components/TugasKepanitiaan'

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const RESPONS_STYLE = {
  menunggu: 'bg-amber-50 text-amber-700 border-amber-200',
  diterima: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ditolak: 'bg-red-50 text-red-700 border-red-200',
}
const RESPONS_LABEL = { menunggu: 'Menunggu', diterima: 'Diterima', ditolak: 'Ditolak' }

function formatDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '')
  return m ? `${m[3]} ${BULAN[Number(m[2]) - 1]} ${m[1]}` : '—'
}

function Info({ label, value }) {
  return (
    <div className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2">
      <div className="text-[10px] font-bold uppercase text-gray-400">{label}</div>
      <div className="font-semibold text-gray-800 mt-0.5">{value}</div>
    </div>
  )
}

function Meta({ item }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs text-gray-600">
      <div>Periode: <strong>{formatDate(item.periodeMulai)} – {formatDate(item.periodeSelesai)}</strong></div>
      <div>Ketua: <strong>{item.namaKetua || '—'}</strong></div>
      <div>Dibuat oleh: <strong>{item.namaPembuat}</strong></div>
      <div>Jumlah anggota: <strong>{item.jumlahAnggota}</strong></div>
    </div>
  )
}

function TolakModal({ item, saving, error, onClose, onSubmit }) {
  const [alasan, setAlasan] = useState('')
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <form
        onSubmit={(event) => { event.preventDefault(); onSubmit(alasan.trim()) }}
        className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-4 bg-red-700 text-white flex items-center justify-between">
          <h3 className="font-bold text-base">Tolak Penugasan Kepanitiaan</h3>
          <button type="button" onClick={onClose} className="text-xl font-bold px-1" aria-label="Tutup">×</button>
        </div>
        <div className="p-6 space-y-3 text-xs">
          <p className="text-gray-600">
            Anda akan menolak penugasan sebagai <strong>{item.peran}</strong> pada <strong>{item.namaKegiatan}</strong>.
          </p>
          {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700">{error}</div>}
          <label className="block font-bold text-gray-700">Alasan penolakan *</label>
          <textarea
            required
            maxLength={255}
            rows={4}
            value={alasan}
            onChange={(e) => setAlasan(e.target.value)}
            placeholder="Contoh: Pada periode tersebut saya sedang cuti / bentrok dengan tugas lain."
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs"
          />
          <div className="text-right text-[11px] text-gray-400">{alasan.length}/255</div>
        </div>
        <div className="px-6 py-3 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold">Batal</button>
          <button type="submit" disabled={saving || !alasan.trim()} className="px-5 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-bold disabled:opacity-60">
            {saving ? 'Mengirim...' : 'Kirim Penolakan'}
          </button>
        </div>
      </form>
    </div>
  )
}

function SuksesModal({ info, onClose }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-6 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-2xl text-[#0F5132]">✓</div>
        <h3 className="text-base font-bold text-[#0B1C30]">Penugasan Berhasil Diterima</h3>
        <p className="mt-2 text-xs text-gray-600">
          Anda kini terdaftar sebagai <strong>{info.peran}</strong> pada kepanitiaan <strong>{info.namaKegiatan}</strong>.
        </p>
        <div className="mt-5 flex justify-center">
          <button type="button" onClick={onClose} className="px-5 py-2 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold">Selesai</button>
        </div>
      </div>
    </div>
  )
}

export default function KepanitiaanSaya({ user, onResponded }) {
  const userId = user?.id ?? user?.id_pengguna

  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [tolakItem, setTolakItem] = useState(null)
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState('')
  const [sukses, setSukses] = useState(null)
  const [toast, setToast] = useState('')

  const loadList = useCallback(async () => {
    if (!userId) return
    setLoading(true)
    setError('')
    try {
      const res = await fetchKepanitiaanSaya(userId)
      setItems(res.data || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => { loadList() }, [loadList])

  useEffect(() => {
    if (!selectedId) { setDetail(null); return undefined }
    let active = true
    setDetailLoading(true)
    setDetailError('')
    fetchDetailSaya(selectedId, userId)
      .then((res) => { if (active) setDetail(res.data) })
      .catch((err) => { if (active) setDetailError(err.message) })
      .finally(() => { if (active) setDetailLoading(false) })
    return () => { active = false }
  }, [selectedId, userId])

  async function openBerkas(id, setErr) {
    try {
      const blob = await fetchBerkasSayaBlob(id, userId)
      const url = URL.createObjectURL(blob)
      window.open(url, '_blank', 'noopener')
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (err) {
      setErr(err.message)
    }
  }

  async function submitRespons(item, status, alasan) {
    setSaving(true)
    setActionError('')
    try {
      await responKepanitiaan(item.id, { idPengguna: userId, status, alasan })
      setTolakItem(null)
      await loadList()
      onResponded?.()
      if (status === 'diterima') {
        setDetail((d) => (d ? { ...d, saya: { ...d.saya, statusRespons: 'diterima' } } : d))
        setSukses(item)
      } else {
        setSelectedId(null)
        setToast('Penolakan berhasil dikirim.')
        setTimeout(() => setToast(''), 3500)
      }
    } catch (err) {
      setActionError(err.message)
    } finally {
      setSaving(false)
    }
  }

  if (!userId) return <div className="p-8 text-sm text-gray-500">Sesi login tidak ditemukan.</div>

  const modals = (
    <>
      {tolakItem && (
        <TolakModal
          item={tolakItem}
          saving={saving}
          error={actionError}
          onClose={() => { setTolakItem(null); setActionError('') }}
          onSubmit={(alasan) => submitRespons(tolakItem, 'ditolak', alasan)}
        />
      )}
      {sukses && <SuksesModal info={sukses} onClose={() => setSukses(null)} />}
    </>
  )

  // ─── Detail (3.81) ───
  if (selectedId) {
    const infoAksi = detail
      ? { id: detail.id, namaKegiatan: detail.namaKegiatan, peran: detail.saya.peran }
      : null

    return (
      <div className="p-6 sm:p-8 space-y-5">
        <button type="button" onClick={() => setSelectedId(null)} className="px-3.5 py-2 rounded-xl bg-white hover:bg-gray-50 border border-gray-200 text-xs font-bold text-gray-700">
          ← Kembali ke daftar kepanitiaan
        </button>

        {detail?.saya.statusRespons === 'menunggu' && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
            Periksa detail kepanitiaan di bawah dengan teliti sebelum memutuskan untuk menerima atau menolak.
          </div>
        )}
        {actionError && !tolakItem && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">{actionError}</div>
        )}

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
                  <h2 className="text-lg font-bold text-[#0B1C30]">{detail.namaKegiatan}</h2>
                  <p className="text-xs text-gray-500 mt-1">{detail.dasarPenugasan || 'Dasar penugasan belum dicantumkan'}</p>
                </div>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                  {detail.saya.statusRespons === 'menunggu' ? 'Ditunjuk sebagai' : 'Peran Anda:'} {detail.saya.peran}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <Info label="Periode" value={`${formatDate(detail.periodeMulai)} – ${formatDate(detail.periodeSelesai)}`} />
                <Info label="Dibuat oleh" value={detail.namaPembuat} />
                <Info label="Jumlah anggota" value={detail.anggota.filter((a) => a.statusRespons !== 'ditolak').length} />
              </div>
              {detail.adaBerkas ? (
                <button type="button" onClick={() => openBerkas(detail.id, setDetailError)} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-xs font-semibold text-blue-700">
                  📄 Buka dokumen draf / SK: {detail.berkasNama}
                </button>
              ) : (
                <p className="text-xs text-gray-400">Dokumen draf / SK belum diunggah.</p>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-gray-200 overflow-x-auto">
              <div className="px-4 py-3 text-sm font-bold text-gray-800 border-b border-gray-100">Daftar Anggota</div>
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="bg-[#004F28] text-white text-[11px]">
                  <tr>
                    <th className="px-3 py-3">Nama</th>
                    <th className="px-3 py-3">Jabatan / Unit</th>
                    <th className="px-3 py-3">Peran</th>
                    <th className="px-3 py-3">Respons</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700">
                  {detail.anggota.map((a) => (
                    <tr key={a.id} className={a.idPengguna === detail.saya.idPengguna ? 'bg-emerald-50/60' : ''}>
                      <td className="px-3 py-3 font-semibold text-gray-900">
                        {a.nama}{a.idPengguna === detail.saya.idPengguna && <span className="ml-1 text-[10px] font-bold text-[#0F5132]">(Anda)</span>}
                      </td>
                      <td className="px-3 py-3">{a.jabatan}<div className="text-[10px] text-gray-400">{a.unit}</div></td>
                      <td className="px-3 py-3 font-semibold">{a.peran}</td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${RESPONS_STYLE[a.statusRespons]}`}>
                          {RESPONS_LABEL[a.statusRespons]}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {detail.saya.statusRespons === 'diterima' && (
              <TugasKepanitiaan idKepanitiaan={detail.id} userId={userId} onChanged={loadList} />
            )}

            {detail.saya.statusRespons === 'menunggu' && (
              <div className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setSelectedId(null)}
                  className="px-4 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold disabled:opacity-60"
                >
                  Kembali
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => { setActionError(''); setTolakItem(infoAksi) }}
                    className="px-4 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold disabled:opacity-60"
                  >
                    Tolak
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => submitRespons(infoAksi, 'diterima', '')}
                    className="px-4 py-2 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold disabled:opacity-60"
                  >
                    {saving ? 'Memproses...' : 'Setuju'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {modals}
      </div>
    )
  }

  // ─── Daftar (3.80) ───
  const menunggu = items.filter((i) => i.statusRespons === 'menunggu')
  const diterima = items.filter((i) => i.statusRespons === 'diterima')
  const ditolak = items.filter((i) => i.statusRespons === 'ditolak')

  return (
    <div className="p-6 sm:p-8 space-y-6">
      {toast && <div className="fixed top-6 right-6 z-50 bg-[#0F5132] text-white px-5 py-3 rounded-xl shadow-lg text-sm font-semibold">✓ {toast}</div>}

      <div>
        <h1 className="text-2xl font-bold text-[#0B1C30]">Kepanitiaan</h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-2xl">
          Lihat penugasan kepanitiaan yang menunjuk Anda, periksa detailnya, lalu terima atau tolak.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
          <span>{error}</span>
          <button type="button" onClick={loadList} className="ml-auto px-3 py-1 rounded-lg bg-red-100 font-semibold">Coba Lagi</button>
        </div>
      )}

      {loading ? (
        <div className="h-32 bg-white rounded-2xl border border-gray-200 animate-pulse" />
      ) : items.length === 0 && !error ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center text-sm text-gray-400">
          Belum ada penugasan kepanitiaan untuk Anda.
        </div>
      ) : (
        <>
          {menunggu.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold text-amber-800">Menunggu Respons Anda ({menunggu.length})</h2>
              {menunggu.map((item) => (
                <div key={item.id} className="bg-white rounded-2xl border border-amber-200 p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-base font-bold text-[#0B1C30]">{item.namaKegiatan}</div>
                      <div className="text-xs text-gray-500">{item.dasarPenugasan || 'Dasar penugasan belum dicantumkan'}</div>
                    </div>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-700 text-[11px] font-bold">
                      Ditunjuk sebagai {item.peran}
                    </span>
                  </div>
                  <Meta item={item} />
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => { setActionError(''); setSelectedId(item.id) }}
                      className="px-4 py-2 rounded-lg bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold"
                    >
                      Lihat Detail
                    </button>
                  </div>
                </div>
              ))}
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-sm font-bold text-gray-800">Kepanitiaan Saya ({diterima.length})</h2>
            {diterima.length === 0 ? (
              <p className="text-xs text-gray-400">Belum ada kepanitiaan yang Anda terima.</p>
            ) : diterima.map((item) => (
              <button key={item.id} type="button" onClick={() => { setActionError(''); setSelectedId(item.id) }} className="w-full text-left bg-white rounded-2xl border border-gray-200 hover:border-[#0F5132]/50 hover:bg-emerald-50/30 p-5 space-y-2 transition-colors">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="text-base font-bold text-[#0B1C30]">{item.namaKegiatan}</div>
                  <div className="flex flex-wrap gap-2">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${
                      item.statusKepanitiaan === 'selesai'
                        ? 'border-gray-200 bg-gray-100 text-gray-600'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    }`}>
                      {item.statusKepanitiaan === 'selesai' ? 'Selesai' : 'Aktif'}
                    </span>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                      {item.peran}
                    </span>
                  </div>
                </div>
                <Meta item={item} />
              </button>
            ))}
          </section>

          {ditolak.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold text-gray-500">Ditolak ({ditolak.length})</h2>
              {ditolak.map((item) => (
                <div key={item.id} className="bg-white rounded-2xl border border-gray-200 p-4 text-xs text-gray-600">
                  <div className="font-bold text-gray-800">{item.namaKegiatan} <span className="font-normal text-gray-400">· {item.peran}</span></div>
                  <div className="mt-1">Alasan: {item.alasanPenolakan || '—'} <span className="text-gray-400">({item.tglRespons || '—'})</span></div>
                </div>
              ))}
            </section>
          )}
        </>
      )}

      {modals}
    </div>
  )
}
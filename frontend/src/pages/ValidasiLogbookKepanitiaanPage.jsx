import { useCallback, useEffect, useState } from 'react'
import { API_BASE_URL } from '../services/apiConfig'
import { fetchCommitteeReviewQueue, fetchLogbookDetail, reviewSubordinateLogbook } from '../services/logbookApi'

const formatDate = (value) => {
  if (!value) return '—'
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })
}

export default function ValidasiLogbookKepanitiaanPage({ user }) {
  const userId = user?.id ?? user?.id_pengguna
  const [rows, setRows] = useState([])
  const [selected, setSelected] = useState(null)
  const [detail, setDetail] = useState(null)
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    setLoading(true)
    try { setRows(await fetchCommitteeReviewQueue(userId)); setError('') }
    catch (err) { setError(err.message) }
    finally { setLoading(false) }
  }, [userId])

  useEffect(() => { refresh() }, [refresh])

  async function openDetail(row) {
    setSelected(row)
    setDetail(null)
    setNote('')
    try {
      const result = await fetchLogbookDetail(row.id, userId)
      setDetail(result.data)
    } catch (err) { setError(err.message) }
  }

  async function decide(action) {
    if (action === 'tolak' && !note.trim()) { setError('Alasan penolakan wajib diisi.'); return }
    setSaving(true)
    setError('')
    try {
      await reviewSubordinateLogbook(selected.id, { idSupervisor: userId, action, komentar: note.trim() })
      setMessage(action === 'validasi' ? 'Logbook disetujui dan tervalidasi.' : 'Logbook ditolak. Alasan tersimpan pada riwayat validasi.')
      setSelected(null)
      setDetail(null)
      await refresh()
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }

  return (
    <main className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">Kepanitiaan · Validasi</p>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">Validasi Logbook Kepanitiaan</h1>
          <p className="text-sm text-slate-500 mt-1">Logbook Ketua Panitia untuk Super Admin/SDM, dan logbook anggota untuk Ketua Panitia terkait.</p>
        </div>
        <button onClick={refresh} className="px-4 py-2 rounded-lg border border-gray-200 bg-white text-xs font-semibold hover:bg-gray-50">Muat ulang</button>
      </div>

      {message && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}<button className="ml-3 font-bold" onClick={() => setMessage('')}>Tutup</button></div>}
      {error && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-bold text-slate-800">Menunggu pemeriksaan <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">{rows.length}</span></h2>
        </div>
        {loading ? <div className="p-10 text-center text-sm text-slate-500">Memuat logbook...</div> : rows.length === 0 ? <div className="p-10 text-center text-sm text-slate-500">Tidak ada logbook kepanitiaan yang menunggu pemeriksaan.</div> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500"><tr><th className="px-4 py-3">Kegiatan / Periode</th><th className="px-4 py-3">Pengirim</th><th className="px-4 py-3">Jabatan Panitia</th><th className="px-4 py-3">Tanggal Logbook</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Detail</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{rows.map((row) => <tr key={row.id} className="hover:bg-slate-50/70">
              <td className="px-4 py-3"><div className="font-bold text-slate-800">{row.namaKepanitiaan}</div><div className="text-slate-500 mt-1">{formatDate(row.periode_mulai)} – {formatDate(row.periode_selesai)}</div></td>
              <td className="px-4 py-3 font-semibold text-slate-700">{row.namaPegawai}</td><td className="px-4 py-3">{row.jabatanKepanitiaan}</td><td className="px-4 py-3">{row.tanggal}</td>
              <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 font-bold ${row.status === 'divalidasi' ? 'bg-emerald-50 text-emerald-700' : row.status === 'dikembalikan' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>{row.status === 'divalidasi' ? 'Tervalidasi' : row.status === 'dikembalikan' ? 'Ditolak' : 'Menunggu Validasi'}</span></td>
              <td className="px-4 py-3"><button onClick={() => openDetail(row)} className="rounded-lg bg-emerald-700 px-3 py-2 font-bold text-white hover:bg-emerald-800">Buka</button></td>
            </tr>)}</tbody>
          </table></div>
        )}
      </section>

      {selected && <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-3 sm:p-6">
        <section className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl">
          <header className="sticky top-0 bg-emerald-800 text-white px-5 py-4 flex items-start justify-between gap-3">
            <div><h2 className="font-bold text-base">Detail Logbook Kepanitiaan</h2><p className="mt-1 text-xs text-emerald-100">{selected.namaKepanitiaan} · {selected.namaPegawai}</p></div>
            <button onClick={() => setSelected(null)} aria-label="Tutup" className="text-xl leading-none">×</button>
          </header>
          {!detail ? <div className="p-8 text-center text-sm text-slate-500">Memuat detail...</div> : <div className="p-5 space-y-4 text-sm">
            <div className="grid sm:grid-cols-2 gap-3">
              <Info label="Kegiatan" value={detail.logbook.nama_kepanitiaan || selected.namaKepanitiaan} />
              <Info label="Periode Kepanitiaan" value={`${formatDate(detail.logbook.periode_mulai_kepanitiaan || selected.periode_mulai)} – ${formatDate(detail.logbook.periode_selesai_kepanitiaan || selected.periode_selesai)}`} />
              <Info label="Jabatan" value={detail.logbook.jabatan_kepanitiaan || selected.jabatanKepanitiaan} />
              <Info label="Tanggal kegiatan" value={detail.logbook.tanggalFormatted} />
              <Info label="Periode logbook" value={detail.logbook.periode} />
              <Info label="Status" value={detail.logbook.statusLabel} />
              <Info label="Judul kegiatan" value={detail.logbook.judul} />
            </div>
            <TextBlock label="Uraian aktivitas" value={detail.logbook.uraian} />
            <TextBlock label="Target / output" value={detail.logbook.target} />
            <TextBlock label="Hasil / realisasi" value={detail.logbook.hasil} />
            <div>
              <h3 className="mb-2 text-xs font-bold uppercase text-slate-500">Bukti pendukung</h3>
              {(detail.bukti || []).length ? <ul className="space-y-2">{detail.bukti.map((file) => <li key={file.id_bukti} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs"><span className="truncate">{file.nama_berkas}</span><a href={`${API_BASE_URL}/logbook/${selected.id}/bukti/${file.id_bukti}?viewerId=${encodeURIComponent(userId)}`} target="_blank" rel="noreferrer" className="shrink-0 font-bold text-emerald-700 underline">Lihat bukti</a></li>)}</ul> : <p className="text-xs text-slate-500">Tidak ada bukti pendukung.</p>}
            </div>
            {(detail.riwayatValidasi || []).length > 0 && <div><h3 className="mb-2 text-xs font-bold uppercase text-slate-500">Riwayat validasi</h3><div className="space-y-2">{detail.riwayatValidasi.map((item) => <div key={item.id_validasi} className="rounded-xl border border-slate-200 p-3 text-xs"><div className="font-bold text-slate-800">{item.validator_nama} · {item.keputusan === 'divalidasi' ? 'Disetujui' : 'Ditolak'}</div><div className="mt-1 text-slate-500">{item.waktu_validasi}</div>{item.alasan_pengembalian && <p className="mt-2 whitespace-pre-wrap text-red-700">Alasan: {item.alasan_pengembalian}</p>}</div>)}</div></div>}
            <div><label className="mb-1 block text-xs font-bold text-slate-700">Catatan / alasan penolakan</label><textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} placeholder="Opsional saat menyetujui; wajib diisi saat menolak." className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
              <button disabled={saving} onClick={() => setSelected(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold">Tutup</button>
              {['diajukan', 'direview'].includes(detail.logbook.status) && Number(detail.logbook.id_peninjau_aktif) === Number(userId) && <><button disabled={saving} onClick={() => decide('tolak')} className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-60">{saving ? 'Memproses...' : 'Tolak'}</button><button disabled={saving} onClick={() => decide('validasi')} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-60">{saving ? 'Memproses...' : 'Setujui'}</button></>}
            </div>
          </div>}
        </section>
      </div>}
    </main>
  )
}

function Info({ label, value }) { return <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><div className="text-[10px] font-bold uppercase text-slate-500">{label}</div><div className="mt-1 font-semibold text-slate-800">{value || '—'}</div></div> }
function TextBlock({ label, value }) { return <div className="rounded-xl border border-slate-200 p-3"><h3 className="mb-1 text-xs font-bold text-slate-600">{label}</h3><p className="whitespace-pre-wrap text-sm text-slate-800">{value || '—'}</p></div> }

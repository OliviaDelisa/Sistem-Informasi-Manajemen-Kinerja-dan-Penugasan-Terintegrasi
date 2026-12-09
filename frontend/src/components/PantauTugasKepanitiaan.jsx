import { useEffect, useMemo, useState } from 'react'
import { fetchTugasPantau } from '../services/kepanitiaanApi'

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const STATUS_STYLE = {
  Diterima: 'bg-blue-50 text-blue-700 border-blue-200',
  Dikerjakan: 'bg-blue-50 text-blue-700 border-blue-200',
  Selesai: 'bg-emerald-50 text-emerald-700 border-emerald-200',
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

export default function PantauTugasKepanitiaan({ idKepanitiaan, userId, anggota = [] }) {
  const [tugas, setTugas] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    fetchTugasPantau(idKepanitiaan, userId)
      .then((res) => { if (active) setTugas(res.data || []) })
      .catch((err) => { if (active) setError(err.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [idKepanitiaan, userId])

  const ringkasan = useMemo(() => {
    return anggota
      .filter((a) => a.statusRespons === 'diterima')
      .map((a) => {
        const valid = tugas.filter((t) => t.idPenerima === a.idPengguna && t.status !== 'Dibatalkan')
        const rata = valid.length ? Math.round(valid.reduce((s, t) => s + t.persenProgres, 0) / valid.length) : 0
        return {
          ...a,
          jumlah: valid.length,
          selesai: valid.filter((t) => t.status === 'Selesai').length,
          rata,
        }
      })
  }, [anggota, tugas])

  const validAll = tugas.filter((t) => t.status !== 'Dibatalkan')
  const rataTotal = validAll.length
    ? Math.round(validAll.reduce((s, t) => s + t.persenProgres, 0) / validAll.length)
    : 0

  if (loading) return <div className="h-24 bg-white rounded-2xl border border-gray-200 animate-pulse" />
  if (error) return <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>

  return (
    <section className="space-y-4">
      <h2 className="text-base font-bold text-slate-900">Progres Tugas Kepanitiaan</h2>

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-gray-200 bg-white p-4">
          <div className="text-2xl font-black text-[#0B1C30]">{validAll.length}</div>
          <div className="text-xs font-semibold text-gray-500">Total tugas</div>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="text-2xl font-black text-emerald-700">{validAll.filter((t) => t.status === 'Selesai').length}</div>
          <div className="text-xs font-semibold text-emerald-700">Selesai</div>
        </div>
        <div className="rounded-2xl border border-gray-200 bg-white p-4">
          <div className="text-2xl font-black text-[#0F5132]">{rataTotal}%</div>
          <div className="text-xs font-semibold text-gray-500">Rata-rata progres</div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-x-auto" tabIndex={0} role="region" aria-label="Ringkasan tugas anggota">
        <div className="px-4 py-3 text-sm font-bold text-slate-800 border-b border-slate-100">Progres per Anggota</div>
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
            {ringkasan.length === 0 ? (
              <tr><td colSpan="5" className="px-3 py-8 text-center text-gray-400">Belum ada anggota yang menerima penugasan.</td></tr>
            ) : ringkasan.map((a) => (
              <tr key={a.idPengguna}>
                <td className="px-3 py-3 font-semibold text-gray-900">{a.nama}<div className="text-[10px] font-normal text-gray-400">{a.jabatan}</div></td>
                <td className="px-3 py-3">{a.peran}</td>
                <td className="px-3 py-3 text-center font-semibold">{a.jumlah}</td>
                <td className="px-3 py-3 text-center font-semibold">{a.selesai}</td>
                <td className="px-3 py-3">
                  <div className="text-[11px] font-bold text-gray-700 mb-1">{a.jumlah ? `${a.rata}%` : 'Belum ada tugas'}</div>
                  <ProgressBar value={a.rata} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-x-auto" tabIndex={0} role="region" aria-label="Rincian tugas kepanitiaan">
        <div className="px-4 py-3 text-sm font-bold text-slate-800 border-b border-slate-100">Daftar Tugas ({tugas.length})</div>
        <table className="w-full min-w-[900px] text-left text-xs">
          <thead className="bg-emerald-50/85 border-b border-emerald-200/80 text-[#0F5132] font-bold uppercase tracking-wider text-[11px]">
            <tr>
              <th className="px-4 py-3.5">Penerima</th>
              <th className="px-4 py-3.5">Tugas</th>
              <th className="px-4 py-3.5">Diberikan oleh</th>
              <th className="px-4 py-3.5">Prioritas / Tenggat</th>
              <th className="px-4 py-3.5">Status</th>
              <th className="px-4 py-3.5 w-48">Progres</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-gray-700">
            {tugas.length === 0 ? (
              <tr><td colSpan="6" className="px-3 py-8 text-center text-gray-400">Ketua belum memberikan tugas.</td></tr>
            ) : tugas.map((t) => (
              <tr key={t.id} className="align-top">
                <td className="px-3 py-3 font-semibold text-gray-900">{t.namaPenerima}</td>
                <td className="px-3 py-3 max-w-xs">
                  {Array.isArray(t.rincianTugas) && t.rincianTugas.length > 1 ? (
                    <ol className="list-decimal pl-4 space-y-0.5">
                      {t.rincianTugas.map((pt, idx) => (
                        <li key={idx}>{pt}</li>
                      ))}
                    </ol>
                  ) : (
                    <div>{t.deskripsi}</div>
                  )}
                  {t.catatanProgres && <div className="text-[11px] text-gray-500 mt-1">Catatan: {t.catatanProgres}</div>}
                </td>
                <td className="px-3 py-3">{t.namaPemberi}</td>
                <td className="px-3 py-3 whitespace-nowrap">
                  <Pill className={PRIORITAS_STYLE[t.prioritas] || PRIORITAS_STYLE.Sedang}>{t.prioritas}</Pill>
                  <div className="text-[11px] text-gray-500 mt-1">{formatDate(t.tenggat)}</div>
                </td>
                <td className="px-3 py-3"><Pill className={STATUS_STYLE[t.status] || STATUS_STYLE.Diterima}>{t.status}</Pill></td>
                <td className="px-3 py-3">
                  <div className="text-[11px] font-bold text-gray-700 mb-1">{t.persenProgres}%</div>
                  <ProgressBar value={t.persenProgres} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
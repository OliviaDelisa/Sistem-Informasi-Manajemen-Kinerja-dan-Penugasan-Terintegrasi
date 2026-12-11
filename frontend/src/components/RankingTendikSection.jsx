import React, { useState, useEffect, useCallback } from 'react'
import { fetchKasiUnits, fetchRankingTendik } from '../services/hierarchyApi'

const SORT_OPTIONS = [
  { value: 'skor_tertinggi', label: 'Skor Kinerja Tertinggi → Terendah' },
  { value: 'skor_terendah', label: 'Skor Kinerja Terendah → Tertinggi' },
  { value: 'tugas_terbanyak', label: 'Tugas Selesai Terbanyak → Tersedikit' },
  { value: 'tugas_tersedikit', label: 'Tugas Selesai Tersedikit → Terbanyak' },
]

function RankBadge({ originalRank, currentRank, isScoreDesc }) {
  const rankNum = originalRank || currentRank
  let badgeClass = 'bg-slate-100 text-slate-700 border-slate-200'
  let icon = ''

  if (rankNum === 1) {
    badgeClass = 'bg-amber-100 text-amber-900 border-amber-300 shadow-2xs'
    icon = '🥇 '
  } else if (rankNum === 2) {
    badgeClass = 'bg-slate-200 text-slate-800 border-slate-300'
    icon = '🥈 '
  } else if (rankNum === 3) {
    badgeClass = 'bg-orange-100 text-orange-900 border-orange-300'
    icon = '🥉 '
  }

  return (
    <div className="flex flex-col items-start gap-0.5">
      <span
        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-extrabold border ${badgeClass}`}
        title={`Peringkat Kinerja #${rankNum}`}
      >
        {icon}#{rankNum}
      </span>
      {!isScoreDesc && (
        <span className="text-[10px] text-slate-400 font-medium pl-1">
          Baris {currentRank}
        </span>
      )}
    </div>
  )
}

function ScoreDetailModal({ item, onClose }) {
  if (!item) return null
  const b = item.skor_breakdown || {}

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-gradient-to-r from-[#0F5132] to-[#157347] text-white flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded-full">
                Peringkat #{item.original_rank}
              </span>
              {item.is_top_performer && (
                <span className="text-[11px] font-bold bg-amber-300 text-amber-950 px-2 py-0.5 rounded-full">
                  ★ Tendik Terbaik
                </span>
              )}
            </div>
            <h3 className="text-base font-extrabold mt-1.5">{item.nama}</h3>
            <p className="text-xs text-emerald-100 mt-0.5">
              {item.nama_jabatan} · {item.nama_unit}
            </p>
            <p className="text-[11px] text-emerald-100/90 mt-0.5">
              Atasan / Kasi: {item.nama_kasi}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white text-lg font-bold leading-none px-1.5 py-0.5 rounded-lg hover:bg-white/10 cursor-pointer"
            aria-label="Tutup rincian"
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold text-emerald-800 uppercase tracking-wide">
                Skor Kinerja Otomatis
              </p>
              <p className="text-xs text-emerald-700 mt-0.5">
                Dihitung otomatis dari penugasan, logbook disetujui, dan catatan disiplin.
              </p>
            </div>
            <div className="text-3xl font-extrabold text-[#0F5132] tabular-nums">
              {item.skor_kinerja}
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <h4 className="font-bold text-slate-800">Rincian Komponen Perhitungan (Read-Only)</h4>

            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              <div className="px-3.5 py-2.5 flex items-center justify-between bg-emerald-50/30">
                <div>
                  <span className="font-semibold text-slate-800">Tugas Selesai Tepat Waktu</span>
                  <span className="text-slate-500 ml-1.5">({item.tugas_tepat_waktu} × 10 poin)</span>
                </div>
                <span className="font-bold text-emerald-700 tabular-nums">
                  +{b.poin_tepat_waktu ?? item.tugas_tepat_waktu * 10}
                </span>
              </div>

              <div className="px-3.5 py-2.5 flex items-center justify-between bg-emerald-50/20">
                <div>
                  <span className="font-semibold text-slate-800">Tugas Selesai Terlambat</span>
                  <span className="text-slate-500 ml-1.5">({item.tugas_selesai_terlambat} × 5 poin)</span>
                </div>
                <span className="font-bold text-emerald-700 tabular-nums">
                  +{b.poin_selesai_terlambat ?? item.tugas_selesai_terlambat * 5}
                </span>
              </div>

              <div className="px-3.5 py-2.5 flex items-center justify-between bg-emerald-50/10">
                <div>
                  <span className="font-semibold text-slate-800">Logbook Disetujui</span>
                  <span className="text-slate-500 ml-1.5">({item.logbook_disetujui} × 2 poin)</span>
                </div>
                <span className="font-bold text-emerald-700 tabular-nums">
                  +{b.poin_logbook ?? item.logbook_disetujui * 2}
                </span>
              </div>

              <div className="px-3.5 py-2.5 flex items-center justify-between bg-rose-50/20">
                <div>
                  <span className="font-semibold text-slate-800">Penalti Tugas Overdue Aktif</span>
                  <span className="text-slate-500 ml-1.5">({item.tugas_overdue} × -5 poin)</span>
                </div>
                <span className="font-bold text-rose-700 tabular-nums">
                  -{b.penalti_overdue ?? item.tugas_overdue * 5}
                </span>
              </div>

              <div className="px-3.5 py-2.5 flex items-center justify-between bg-rose-50/40">
                <div>
                  <span className="font-semibold text-slate-800">Penalti Pelanggaran Logbook Fatal</span>
                  <span className="text-slate-500 ml-1.5">({item.pelanggaran_fatal} × -15 poin)</span>
                </div>
                <span className="font-bold text-rose-700 tabular-nums">
                  -{b.penalti_fatal ?? item.pelanggaran_fatal * 15}
                </span>
              </div>

              <div className="px-3.5 py-2.5 flex items-center justify-between bg-amber-50/30">
                <div>
                  <span className="font-semibold text-slate-800">Penalti Keterlambatan Presensi</span>
                  <span className="text-slate-500 ml-1.5">({item.presensi_terlambat} × -2 poin)</span>
                </div>
                <span className="font-bold text-amber-700 tabular-nums">
                  -{b.penalti_presensi ?? item.presensi_terlambat * 2}
                </span>
              </div>

              <div className="px-3.5 py-2.5 flex items-center justify-between bg-slate-50 font-extrabold text-slate-900">
                <span>Total Skor Akhir (Minimal 0)</span>
                <span className="text-[#0F5132] text-sm tabular-nums">{item.skor_kinerja}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer transition-colors"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function RankingTendikSection({ user }) {
  const isKasi = user?.roleKey === 'kasi'

  const [sortBy, setSortBy] = useState('skor_tertinggi')
  const [kasiId, setKasiId] = useState('')
  const [search, setSearch] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  const [kasiOptions, setKasiOptions] = useState([])
  const [rows, setRows] = useState([])
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedItem, setSelectedItem] = useState(null)

  useEffect(() => {
    if (isKasi || !user?.id) return
    fetchKasiUnits(user.id)
      .then((list) => setKasiOptions(Array.isArray(list) ? list : []))
      .catch(() => setKasiOptions([]))
  }, [isKasi, user?.id])

  const loadRanking = useCallback(async () => {
    if (!user?.id) return
    setLoading(true)
    setError('')
    try {
      const res = await fetchRankingTendik(user.id, {
        sort_by: sortBy,
        kasi_id: !isKasi && kasiId ? kasiId : undefined,
        search,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
      })
      setRows(Array.isArray(res.data) ? res.data : [])
      setSummary(res.summary || null)
    } catch (err) {
      setError(err.message || 'Gagal memuat pemeringkatan Tendik.')
      setRows([])
      setSummary(null)
    } finally {
      setLoading(false)
    }
  }, [user?.id, sortBy, isKasi, kasiId, search, startDate, endDate])

  useEffect(() => {
    const timer = setTimeout(() => {
      loadRanking()
    }, 180)
    return () => clearTimeout(timer)
  }, [loadRanking])

  const handleReset = () => {
    setSortBy('skor_tertinggi')
    setKasiId('')
    setSearch('')
    setStartDate('')
    setEndDate('')
  }

  const topPerformer = summary?.top_performer

  return (
    <div className="space-y-5">
      {/* 4 Kartu Ringkasan Highlight */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-gradient-to-br from-amber-50 to-white rounded-2xl border border-amber-200/80 p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-amber-800">
              🥇 Tendik Terbaik (#1)
            </span>
            {topPerformer && (
              <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-amber-200/70 text-amber-950">
                Skor {topPerformer.skor_kinerja}
              </span>
            )}
          </div>
          <p className="text-sm font-extrabold text-slate-900 mt-2 truncate" title={topPerformer?.nama || '-'}>
            {topPerformer ? topPerformer.nama : '-'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 truncate">
            {topPerformer
              ? `${topPerformer.tugas_selesai} tugas selesai · ${topPerformer.nama_kasi}`
              : 'Belum ada data Tendik'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Total Tendik Dinilai
          </span>
          <p className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
            {summary?.total_tendik ?? 0}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {isKasi ? 'Staf bawahan langsung Anda' : 'Tendik aktif dalam lingkup filter'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Rata-rata Tugas Selesai
          </span>
          <p className="text-2xl font-extrabold text-[#0F5132] mt-1.5 tabular-nums">
            {summary?.rata_rata_tugas_selesai ?? 0}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Tugas selesai per Tendik</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Total Catatan Disiplin
          </span>
          <p className="text-2xl font-extrabold text-rose-700 mt-1.5 tabular-nums">
            {summary?.total_pelanggaran_disiplin ?? 0}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Termasuk {summary?.total_pelanggaran_fatal ?? 0} pelanggaran logbook fatal
          </p>
        </div>
      </div>

      {/* Filter & Sort Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1 min-w-[230px]">
          <label className="text-[11px] font-semibold text-slate-500">Urutkan Peringkat</label>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold bg-slate-50/70 focus:bg-white focus:border-[#0F5132] focus:outline-none"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {!isKasi && (
          <div className="flex flex-col gap-1 min-w-[200px]">
            <label className="text-[11px] font-semibold text-slate-500">Unit / Kasi</label>
            <select
              value={kasiId}
              onChange={(e) => setKasiId(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-medium bg-slate-50/70 focus:bg-white focus:border-[#0F5132] focus:outline-none"
            >
              <option value="">Semua Unit / Kasi</option>
              {kasiOptions.map((k) => (
                <option key={k.id_pengguna} value={k.id_pengguna}>
                  {k.nama_jabatan} ({k.nama})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex flex-col gap-1 flex-1 min-w-[180px]">
          <label className="text-[11px] font-semibold text-slate-500">Cari Nama / Jabatan</label>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ketik nama Tendik..."
            className="h-10 px-3 rounded-xl border border-slate-200 text-xs bg-slate-50/70 focus:bg-white focus:border-[#0F5132] focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-semibold text-slate-500">Dari Tanggal</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="h-10 px-3 rounded-xl border border-slate-200 text-xs bg-slate-50/70 focus:bg-white focus:border-[#0F5132] focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-semibold text-slate-500">Sampai Tanggal</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="h-10 px-3 rounded-xl border border-slate-200 text-xs bg-slate-50/70 focus:bg-white focus:border-[#0F5132] focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="h-10 px-3.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-semibold cursor-pointer transition-colors"
        >
          Reset Filter
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadRanking}
            className="px-3 py-1 rounded-lg bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* Tabel Pemeringkatan Tendik */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">
              Papan Pemeringkatan Tenaga Kependidikan (Otomatis)
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Skor dihitung otomatis dari ketepatan penugasan, logbook disetujui, serta pengurangan keterlambatan &amp; pelanggaran disiplin.
            </p>
          </div>
          <span className="text-[11px] font-semibold text-slate-500">
            Menampilkan {rows.length} Tendik
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Peringkat</th>
                <th className="py-3 px-4">Nama Tendik &amp; Jabatan</th>
                <th className="py-3 px-4">Unit / Kasi</th>
                <th className="py-3 px-4 text-center">Tugas Selesai</th>
                <th className="py-3 px-4 text-center">Logbook Disetujui</th>
                <th className="py-3 px-4 text-center">Pelanggaran / Disiplin</th>
                <th className="py-3 px-4 text-center">Skor Kinerja</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400 font-medium">
                    Menghitung pemeringkatan Tendik...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400 font-medium">
                    Tidak ada data Tendik yang sesuai dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                rows.map((item) => (
                  <tr
                    key={item.id_pengguna}
                    className={`hover:bg-slate-50/80 transition-colors ${
                      item.is_top_performer ? 'bg-amber-50/30' : ''
                    }`}
                  >
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <RankBadge
                        originalRank={item.original_rank}
                        currentRank={item.rank}
                        isScoreDesc={sortBy === 'skor_tertinggi'}
                      />
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-slate-900">{item.nama}</span>
                        {item.is_top_performer && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                            ★ Tendik Terbaik
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{item.nama_jabatan}</p>
                    </td>

                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-slate-700">{item.nama_kasi}</p>
                      <p className="text-[11px] text-slate-400">{item.nama_unit}</p>
                    </td>

                    <td className="py-3.5 px-4 text-center">
                      <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                        {item.tugas_selesai}
                      </span>
                      <p className="text-[10.5px] text-slate-500 mt-0.5">
                        {item.tugas_tepat_waktu} tepat · {item.tugas_selesai_terlambat} telat
                      </p>
                    </td>

                    <td className="py-3.5 px-4 text-center">
                      <span className="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold tabular-nums">
                        {item.logbook_disetujui}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-center">
                      {item.pelanggaran_fatal > 0 ? (
                        <div className="flex flex-col items-center gap-0.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                            {item.pelanggaran_fatal} Fatal
                          </span>
                          {item.tugas_terlambat > 0 && (
                            <span className="text-[10px] text-amber-700">
                              +{item.tugas_terlambat} telat
                            </span>
                          )}
                        </div>
                      ) : item.total_catatan_disiplin > 0 ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          {item.total_catatan_disiplin} Keterlambatan
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Bersih
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-center">
                      <span className="inline-flex items-center justify-center min-w-[44px] px-2.5 py-1 rounded-xl bg-[#0F5132]/10 text-[#0F5132] font-extrabold text-sm tabular-nums">
                        {item.skor_kinerja}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedItem(item)}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 hover:border-[#0F5132] hover:text-[#0F5132] text-slate-700 text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        Detail Rincian
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ScoreDetailModal item={selectedItem} onClose={() => setSelectedItem(null)} />
    </div>
  )
}

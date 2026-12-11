import React, { useState, useEffect, useCallback } from 'react';
import { fetchRekapKinerja, fetchRekapDetailPegawai } from '../services/kinerjaApi';
import UnduhLaporanDialog from '../components/UnduhLaporanDialog';
import RankingTendikSection from '../components/RankingTendikSection';

const RANKING_ALLOWED_ROLES = new Set(['dekan', 'kepalaKantor', 'kasi', 'superadmin']);

function formatDate(val) {
  if (!val) return '-';
  return String(val).slice(0, 10);
}

function WorkloadPill({ kategori, indeks, isOverload }) {
  const style = isOverload
    ? 'bg-rose-50 text-rose-700 border-rose-200'
    : kategori === 'Padat'
    ? 'bg-amber-50 text-amber-700 border-amber-200'
    : kategori === 'Optimal'
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : 'bg-sky-50 text-sky-700 border-sky-200';

  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${style}`}>
      <span>{isOverload ? 'Overload' : kategori}</span>
      <span className="opacity-70">({indeks})</span>
    </span>
  );
}

function DetailGroup({ title, count, emptyText, children }) {
  return (
    <section>
      <h4 className="mb-2 text-sm font-bold text-slate-900">{title} ({count})</h4>
      {count > 0 ? <div className="space-y-2">{children}</div> :
        <p className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-500">{emptyText}</p>}
    </section>
  );
}

function TaskDetailCard({ task }) {
  return (
    <div className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50">
      <div className="flex flex-wrap justify-between gap-2">
        <span className="text-xs font-bold text-[#0F5132]">
          #PN-{String(task.id_penugasan).padStart(3, '0')} · Prioritas {task.prioritas}
        </span>
        <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
          {task.status} ({task.persen_progres || 0}%)
        </span>
      </div>
      <p className="text-sm font-semibold text-slate-900 mt-1">{task.deskripsi}</p>
      {task.nama_kepanitiaan && <p className="text-xs font-medium text-slate-600 mt-1">{task.nama_kepanitiaan}</p>}
      <p className="text-xs text-slate-500 mt-1">
        Tenggat: {formatDate(task.tenggat)} · Pemberi: {task.nama_pemberi || '-'}
      </p>
    </div>
  );
}

function LogbookDetailCard({ entry }) {
  return (
    <div className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50">
      <div className="flex flex-wrap justify-between gap-2">
        <span className="text-xs font-bold text-[#0F5132]">
          {formatDate(entry.tgl_kegiatan)} · {entry.nama_kepanitiaan || entry.kategori}
        </span>
        <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200">
          {entry.statusLabel}
        </span>
      </div>
      <p className="text-sm font-medium text-slate-900 mt-1">{entry.uraian}</p>
      {entry.nama_validator && (
        <p className="text-xs text-emerald-700 mt-1">
          Validator: {entry.nama_validator} ({formatDate(entry.waktu_validasi)})
        </p>
      )}
    </div>
  );
}

export default function RekapKinerjaPage({ user }) {
  const canViewRanking = RANKING_ALLOWED_ROLES.has(user?.roleKey);
  const [activeViewTab, setActiveViewTab] = useState('rekap');
  const [reportOpen, setReportOpen] = useState(false);
  const [filterMode, setFilterMode] = useState('all');
  const [periodeMonth, setPeriodeMonth] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedUnit, setSelectedUnit] = useState('semua');
  const [selectedPegawai, setSelectedPegawai] = useState('');

  const [rows, setRows] = useState([]);
  const [ringkasan, setRingkasan] = useState(null);
  const [filterOptions, setFilterOptions] = useState({ units: [], pegawai: [] });
  const [periodeLabel, setPeriodeLabel] = useState('Semua Periode');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState(null);
  const [detailTab, setDetailTab] = useState('penugasan');

  const buildPeriodParams = useCallback(() => {
    const params = {};
    if (filterMode === 'month' && periodeMonth) {
      params.periode = periodeMonth;
    } else if (filterMode === 'range') {
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;
    }
    if (selectedUnit && selectedUnit !== 'semua') params.unit = selectedUnit;
    if (selectedPegawai) params.pegawai = selectedPegawai;
    return params;
  }, [filterMode, periodeMonth, startDate, endDate, selectedUnit, selectedPegawai]);

  const loadRekap = useCallback(async () => {
    if (!user?.id) return;
    if (filterMode === 'range' && startDate && endDate && endDate < startDate) {
      setError('Tanggal akhir tidak boleh lebih awal dari tanggal awal.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await fetchRekapKinerja(user.id, buildPeriodParams());
      setRows(res.data || []);
      setRingkasan(res.ringkasan || null);
      setFilterOptions(res.filterOptions || { units: [], pegawai: [] });
      setPeriodeLabel(res.periode || 'Semua Periode');
    } catch (err) {
      setError(err.message || 'Gagal memuat rekap kinerja.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, filterMode, startDate, endDate, buildPeriodParams]);

  useEffect(() => {
    loadRekap();
  }, [loadRekap]);

  const handleOpenDetail = async (idPegawai) => {
    setDetailLoading(true);
    setDetailTab('penugasan');
    setDetailData({ loading: true });
    try {
      const params = {};
      if (filterMode === 'month' && periodeMonth) params.periode = periodeMonth;
      if (filterMode === 'range' && startDate && endDate) {
        params.startDate = startDate;
        params.endDate = endDate;
      }
      const res = await fetchRekapDetailPegawai(user.id, idPegawai, params);
      setDetailData(res);
    } catch (err) {
      setDetailData({ error: err.message || 'Gagal memuat detail pegawai.' });
    } finally {
      setDetailLoading(false);
    }
  };

  const detailTasks = detailData?.penugasan || [];
  const memberships = detailData?.kepanitiaan || [];
  const detailLogbooks = detailData?.logbook || [];
  const regularTasks = detailTasks.filter((task) => task.id_kepanitiaan == null);
  const committeeTasks = detailTasks.filter((task) => task.id_kepanitiaan != null);
  const activityLogbooks = detailLogbooks.filter((entry) => !entry.is_kepanitiaan);
  const committeeLogbooks = detailLogbooks.filter((entry) => entry.is_kepanitiaan);

  return (
    <div data-work-page className="p-6 md:p-8 max-w-7xl mx-auto w-full flex flex-col gap-6">
      {/* Clean Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Rekap Kinerja &amp; Beban Kerja
          </h1>
          <span className="text-[11.5px] font-medium text-slate-500">Periode: {periodeLabel}</span>
        </div>

        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setReportOpen(true)}
          className="h-8.5 px-3.5 rounded-xl bg-gradient-to-b from-[#115e36] to-[#0b4627] hover:from-[#157041] hover:to-[#0e5430] text-white text-[11.5px] font-semibold shadow-xs flex items-center gap-1.5 self-start sm:self-auto cursor-pointer transition-all"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          <span>Unduh Laporan</span>
        </button>
      </div>

      {/* Tab Switcher Tahap 7E (Khusus Atasan & Superadmin) */}
      {canViewRanking && (
        <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-slate-100 border border-slate-200/80">
          <button
            type="button"
            onClick={() => setActiveViewTab('rekap')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeViewTab === 'rekap'
                ? 'bg-white text-[#0F5132] shadow-xs border border-slate-200/70'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Rekap Kinerja &amp; Beban Kerja
          </button>
          <button
            type="button"
            onClick={() => setActiveViewTab('ranking')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeViewTab === 'ranking'
                ? 'bg-white text-[#0F5132] shadow-xs border border-slate-200/70'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>🏆 Pemeringkatan Tendik</span>
          </button>
        </div>
      )}

      {canViewRanking && activeViewTab === 'ranking' ? (
        <RankingTendikSection user={user} />
      ) : (
      <>
      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-semibold text-slate-500">Periode</label>
          <select
            value={filterMode}
            onChange={(e) => {
              const v = e.target.value;
              setFilterMode(v);
              if (v === 'month' && !periodeMonth) {
                const now = new Date();
                setPeriodeMonth(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
              }
            }}
            className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-medium bg-slate-50/70 focus:bg-white focus:border-[#0F5132] focus:outline-none"
          >
            <option value="all">Semua Periode</option>
            <option value="month">Per Bulan</option>
            <option value="range">Rentang Tanggal</option>
          </select>
        </div>

        {filterMode === 'month' && (
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-slate-500">Bulan</label>
            <input
              type="month"
              value={periodeMonth}
              onChange={(e) => setPeriodeMonth(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-200 text-xs bg-slate-50/70 focus:bg-white focus:border-[#0F5132] focus:outline-none"
            />
          </div>
        )}

        {filterMode === 'range' && (
          <>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-slate-500">Mulai</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-10 px-3 rounded-xl border border-slate-200 text-xs bg-slate-50/70 focus:bg-white focus:border-[#0F5132] focus:outline-none"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-slate-500">Sampai</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-10 px-3 rounded-xl border border-slate-200 text-xs bg-slate-50/70 focus:bg-white focus:border-[#0F5132] focus:outline-none"
              />
            </div>
          </>
        )}

        {filterOptions.units.length > 1 && (
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-slate-500">Unit Kerja</label>
            <select
              value={selectedUnit}
              onChange={(e) => setSelectedUnit(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-200 text-xs bg-slate-50/70 focus:bg-white focus:border-[#0F5132] focus:outline-none"
            >
              <option value="semua">Semua Unit</option>
              {filterOptions.units.map((u) => (
                <option key={u.id_unit} value={u.id_unit}>
                  {u.nama_unit}
                </option>
              ))}
            </select>
          </div>
        )}

        {filterOptions.pegawai.length > 1 && (
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-slate-500">Pegawai</label>
            <select
              value={selectedPegawai}
              onChange={(e) => setSelectedPegawai(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-200 text-xs bg-slate-50/70 min-w-[190px] focus:bg-white focus:border-[#0F5132] focus:outline-none"
            >
              <option value="">Semua Pegawai</option>
              {filterOptions.pegawai.map((p) => (
                <option key={p.id_pengguna} value={p.id_pengguna}>
                  {p.nama} ({p.nama_jabatan})
                </option>
              ))}
            </select>
          </div>
        )}

        <button
          type="button"
          onClick={loadRekap}
          className="h-9 px-3.5 rounded-xl bg-gradient-to-b from-[#115e36] to-[#0b4627] hover:from-[#157041] hover:to-[#0e5430] text-white text-[11.5px] font-semibold cursor-pointer transition-all"
        >
          Terapkan
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadRekap}
            className="px-3 py-1 rounded-lg bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Summary Strip */}
      {ringkasan && !loading && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
            <div className="text-[11px] font-semibold text-slate-500">Total Pegawai</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{ringkasan.totalPegawai}</div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
            <div className="text-[11px] font-semibold text-slate-500">Overload</div>
            <div className="text-2xl font-extrabold text-rose-600 mt-1 tabular-nums">{ringkasan.totalOverload}</div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs">
            <div className="text-[11px] font-semibold text-slate-500">Kehadiran</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{ringkasan.rataKehadiranPersen}%</div>
          </div>
        </div>
      )}

      {/* Main Rekap Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-slate-400">Memuat rekap kinerja...</div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400">Tidak ada data pegawai pada filter ini.</div>
        ) : (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel rekap kinerja">
            <table className="w-full text-sm max-sm:min-w-[600px]">
              <thead className="bg-emerald-50/85 text-left text-[11px] font-bold text-[#0F5132] uppercase tracking-wider border-b border-emerald-200/80">
                <tr>
                  <th className="px-5 py-3.5">Pegawai &amp; Unit</th>
                  <th className="px-4 py-3.5">Tugas</th>
                  <th className="px-4 py-3.5">Beban Kerja</th>
                  <th className="px-4 py-3.5">Logbook</th>
                  <th className="px-4 py-3.5">Presensi</th>
                  <th className="px-5 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {rows.map((r) => (
                  <tr key={r.id_pengguna} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-slate-900 text-[13px]">{r.nama}</div>
                      <div className="text-[11px] text-slate-500">
                        {r.nama_jabatan} · {r.nama_unit}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-800">
                        {r.penugasan.total_periode} tugas
                      </div>
                      <div className="text-slate-500">
                        {r.penugasan.reguler_periode} reguler · {r.penugasan.kepanitiaan_periode} Kepanitiaan
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        {r.penugasan.aktif} aktif saat ini · {r.penugasan.selesai} selesai
                      </div>
                      {r.jumlah_kepanitiaan > 0 && (
                        <div className="text-slate-500 mt-0.5">
                          Terdaftar di {r.jumlah_kepanitiaan} kepanitiaan
                        </div>
                      )}
                      <div className="text-slate-500 mt-0.5">
                        Progres <strong className="text-[#0F5132]">{r.penugasan.rata_progres}%</strong>
                        {r.penugasan.terlambat > 0 && (
                          <span className="ml-1.5 text-rose-600 font-bold">({r.penugasan.terlambat} lewat tenggat)</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <WorkloadPill
                        kategori={r.beban_kerja.kategori}
                        indeks={r.beban_kerja.indeks}
                        isOverload={r.beban_kerja.is_overload}
                      />
                      <div className="w-28 h-1.5 bg-slate-100 rounded-full mt-1.5 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            r.beban_kerja.is_overload ? 'bg-rose-600' : 'bg-[#0F5132]'
                          }`}
                          style={{ width: `${Math.min(100, r.beban_kerja.indeks)}%` }}
                        />
                      </div>
                      <div className="text-slate-500 mt-1">
                        Aktif {r.penugasan.aktif - r.penugasan.aktif_kepanitiaan} reguler · {r.penugasan.aktif_kepanitiaan} Kepanitiaan
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-800">{r.logbook.total} entri · {r.logbook.tervalidasi} valid</div>
                      <div className="text-slate-500">
                        {r.logbook.kegiatan} Kegiatan · {r.logbook.kepanitiaan} Kepanitiaan
                      </div>
                      <div className="text-slate-500">{r.logbook.diajukan} diajukan</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-800">{r.presensi.persentase_event}%</div>
                      <div className="text-slate-500">
                        {r.presensi.sesi_lengkap}/{r.presensi.total_sesi} sesi
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleOpenDetail(r.id_pengguna)}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 text-[#0F5132] hover:bg-emerald-50 hover:border-emerald-200 text-xs font-bold transition-colors cursor-pointer"
                      >
                        Rincian
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Drill-down Detail Modal */}
      {reportOpen && <UnduhLaporanDialog user={user} onClose={() => setReportOpen(false)} />}

      {detailData && (
        <div className="work-modal fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {detailData.pegawai ? detailData.pegawai.nama : 'Memuat...'}
                </h3>
                {detailData.pegawai && (
                  <p className="text-xs text-slate-500">
                    {detailData.pegawai.nama_jabatan} · {detailData.pegawai.nama_unit} · {detailData.periode}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailData(null)}
                className="w-8 h-8 rounded-xl hover:bg-slate-100 text-slate-500 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {detailLoading || detailData.loading ? (
              <div className="p-10 text-center text-xs text-slate-400">Memuat rincian...</div>
            ) : detailData.error ? (
              <div className="p-8 text-center text-xs text-rose-700">{detailData.error}</div>
            ) : (
              <>
                <div className="px-6 pt-3 border-b border-slate-100 flex flex-wrap gap-2">
                  {[
                    { id: 'penugasan', label: `Tugas (${detailTasks.length})` },
                    { id: 'logbook', label: `Logbook (${detailLogbooks.length})` },
                    { id: 'presensi', label: `Presensi (${detailData.presensi?.length || 0})` },
                    { id: 'disiplin', label: `Disiplin (${detailData.pelanggaran?.length || 0})` },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                        detailTab === t.id
                          ? 'border-[#0F5132] text-[#0F5132]'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="p-6 overflow-y-auto flex-1">
                  {detailTab === 'penugasan' && (
                    <div className="space-y-5">
                      <DetailGroup title="Keanggotaan Kepanitiaan" count={memberships.length} emptyText="Tidak terdaftar di kepanitiaan pada periode ini.">
                        {memberships.map((item) => (
                          <div key={item.id_kepanitiaan} className="rounded-xl border border-slate-200 px-3.5 py-3">
                            <div className="flex flex-wrap justify-between gap-2">
                              <div className="text-sm font-semibold text-slate-900">{item.nama_kegiatan}</div>
                              <span className="text-xs font-medium text-slate-600">
                                {item.status_kepanitiaan === 'selesai' ? 'Selesai' : 'Aktif'}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-500">
                              {item.peran} · {item.status_respons === 'diterima' ? 'Diterima' : 'Menunggu respons'} · {formatDate(item.periode_mulai)} s.d. {formatDate(item.periode_selesai)}
                            </p>
                          </div>
                        ))}
                      </DetailGroup>
                      <DetailGroup title="Penugasan Reguler" count={regularTasks.length} emptyText="Tidak ada penugasan reguler pada periode ini.">
                        {regularTasks.map((task) => <TaskDetailCard key={task.id_penugasan} task={task} />)}
                      </DetailGroup>
                      <DetailGroup title="Tugas Kepanitiaan" count={committeeTasks.length} emptyText="Tidak ada tugas Kepanitiaan yang tercatat pada periode ini.">
                        {committeeTasks.map((task) => <TaskDetailCard key={task.id_penugasan} task={task} />)}
                      </DetailGroup>
                    </div>
                  )}

                  {detailTab === 'logbook' && (
                    <div className="space-y-5">
                      <DetailGroup title="Logbook Kegiatan" count={activityLogbooks.length} emptyText="Tidak ada entri logbook Kegiatan pada periode ini.">
                        {activityLogbooks.map((entry) => <LogbookDetailCard key={entry.id_logbook} entry={entry} />)}
                      </DetailGroup>
                      <DetailGroup title="Logbook Kepanitiaan" count={committeeLogbooks.length} emptyText="Tidak ada entri logbook Kepanitiaan pada periode ini.">
                        {committeeLogbooks.map((entry) => <LogbookDetailCard key={entry.id_logbook} entry={entry} />)}
                      </DetailGroup>
                    </div>
                  )}

                  {detailTab === 'presensi' &&
                    (detailData.presensi?.length ? (
                      <table className="w-full text-xs">
                        <thead className="bg-emerald-50/85 text-left font-bold text-[#0F5132] uppercase border-b border-emerald-200/80">
                          <tr>
                            <th className="p-2.5">Tanggal</th>
                            <th className="p-2.5">Mode</th>
                            <th className="p-2.5">Status</th>
                            <th className="p-2.5">Event</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailData.presensi.map((pr) => (
                            <tr key={pr.id_presensi}>
                              <td className="p-2.5">{formatDate(pr.tgl_sesi)}</td>
                              <td className="p-2.5">{pr.mode_kerja}</td>
                              <td className="p-2.5">{pr.status_sesi}</td>
                              <td className="p-2.5">
                                {pr.event_selesai}/{pr.event_wajib}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="text-xs text-slate-400 text-center py-6">Tidak ada data presensi pada periode ini.</p>
                    ))}

                  {detailTab === 'disiplin' &&
                    (detailData.pelanggaran?.length ? (
                      <div className="flex flex-col gap-2.5">
                        {detailData.pelanggaran.map((d) => (
                          <div key={d.id_pelanggaran} className="p-3.5 rounded-xl border border-rose-200 bg-rose-50/40">
                            <div className="flex justify-between">
                              <span className="text-xs font-bold text-rose-800">{d.jenis_pelanggaran}</span>
                              <span className="text-xs text-slate-500">{formatDate(d.tgl_kejadian)}</span>
                            </div>
                            <p className="text-xs text-slate-700 mt-1">{d.uraian}</p>
                            <p className="text-[11px] text-slate-500 mt-1">Pencatat: {d.nama_pencatat || '-'}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 text-center py-6">Tidak ada catatan pelanggaran disiplin.</p>
                    ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}

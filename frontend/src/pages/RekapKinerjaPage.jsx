import React, { useState, useEffect, useCallback } from 'react';
import { fetchRekapKinerja, fetchRekapDetailPegawai } from '../services/kinerjaApi';

function formatDate(val) {
  if (!val) return '-';
  return String(val).slice(0, 10);
}

function WorkloadPill({ kategori, indeks, isOverload }) {
  const style = isOverload
    ? 'bg-red-100 text-red-800 border-red-200'
    : kategori === 'Padat'
    ? 'bg-amber-100 text-amber-800 border-amber-200'
    : kategori === 'Optimal'
    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
    : 'bg-sky-100 text-sky-800 border-sky-200';

  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${style}`}>
      <span>{isOverload ? 'Overload' : kategori}</span>
      <span className="opacity-75">({indeks})</span>
    </span>
  );
}

export default function RekapKinerjaPage({ user, onOpenLaporan }) {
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

  // Detail drill-down modal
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

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto w-full flex flex-col gap-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold tracking-wider uppercase px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#0F5132]">
            UC-18 • Rekap Kinerja, Beban Kerja & Presensi
          </span>
          <h1 className="text-2xl font-bold text-[#0B1C30] mt-1.5">Rekap Kinerja & Analisis Beban Kerja</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Integrasi data penugasan, indeks beban kerja, logbook kegiatan, dan presensi ({periodeLabel}).
          </p>
        </div>

        {onOpenLaporan && (
          <button
            type="button"
            onClick={onOpenLaporan}
            className="px-4 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#14532D] text-white text-sm font-semibold shadow-2xs flex items-center gap-2 self-start md:self-auto cursor-pointer"
          >
            <span>⬇ Unduh Laporan (PDF / Excel)</span>
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-2xs flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-bold text-gray-500 uppercase">Mode Periode</label>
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
            className="px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white"
          >
            <option value="all">Semua Periode</option>
            <option value="month">Per Bulan</option>
            <option value="range">Rentang Tanggal</option>
          </select>
        </div>

        {filterMode === 'month' && (
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-bold text-gray-500 uppercase">Bulan</label>
            <input
              type="month"
              value={periodeMonth}
              onChange={(e) => setPeriodeMonth(e.target.value)}
              className="px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white"
            />
          </div>
        )}

        {filterMode === 'range' && (
          <>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold text-gray-500 uppercase">Tanggal Awal</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-bold text-gray-500 uppercase">Tanggal Akhir</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white"
              />
            </div>
          </>
        )}

        {filterOptions.units.length > 1 && (
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-bold text-gray-500 uppercase">Unit Kerja</label>
            <select
              value={selectedUnit}
              onChange={(e) => setSelectedUnit(e.target.value)}
              className="px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white"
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
            <label className="text-[11px] font-bold text-gray-500 uppercase">Pegawai</label>
            <select
              value={selectedPegawai}
              onChange={(e) => setSelectedPegawai(e.target.value)}
              className="px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white min-w-[200px]"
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
          className="px-4 py-2 rounded-xl bg-[#0F5132] hover:bg-[#14532D] text-white text-sm font-semibold cursor-pointer"
        >
          Terapkan Filter
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm font-medium flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadRekap}
            className="px-3 py-1 rounded-lg bg-red-700 text-white text-xs font-semibold cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Summary Strip */}
      {ringkasan && !loading && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="text-[11px] font-bold text-gray-500 uppercase">Total Pegawai</div>
            <div className="text-2xl font-extrabold text-[#0B1C30] mt-1">{ringkasan.totalPegawai}</div>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="text-[11px] font-bold text-gray-500 uppercase">Pegawai Overload</div>
            <div className="text-2xl font-extrabold text-red-700 mt-1">{ringkasan.totalOverload}</div>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="text-[11px] font-bold text-gray-500 uppercase">Rata Indeks Beban</div>
            <div className="text-2xl font-extrabold text-[#0B1C30] mt-1">{ringkasan.rataIndeksBeban}</div>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="text-[11px] font-bold text-gray-500 uppercase">Rata Progres Tugas</div>
            <div className="text-2xl font-extrabold text-[#0F5132] mt-1">{ringkasan.rataProgresTugas}%</div>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="text-[11px] font-bold text-gray-500 uppercase">Logbook Valid</div>
            <div className="text-2xl font-extrabold text-[#0F5132] mt-1">{ringkasan.totalLogbookTervalidasi}</div>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <div className="text-[11px] font-bold text-gray-500 uppercase">Rata Kehadiran</div>
            <div className="text-2xl font-extrabold text-[#0B1C30] mt-1">{ringkasan.rataKehadiranPersen}%</div>
          </div>
        </div>
      )}

      {/* Main Rekap Table */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-gray-500">Memuat data rekap kinerja...</div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center">
            <h3 className="text-base font-bold text-[#0B1C30]">Belum ada data rekap</h3>
            <p className="text-sm text-gray-500 mt-1">
              Tidak ditemukan data pegawai pada periode dan filter yang dipilih.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs font-bold text-gray-500 uppercase border-b border-gray-200">
                <tr>
                  <th className="px-5 py-3.5">Pegawai & Unit</th>
                  <th className="px-4 py-3.5">Penugasan</th>
                  <th className="px-4 py-3.5">Indeks Beban Kerja</th>
                  <th className="px-4 py-3.5">Logbook</th>
                  <th className="px-4 py-3.5">Presensi</th>
                  <th className="px-4 py-3.5 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((r) => (
                  <tr key={r.id_pengguna} className="hover:bg-gray-50/70">
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-[#0B1C30]">{r.nama}</div>
                      <div className="text-xs text-gray-500">
                        {r.nama_jabatan} • {r.nama_unit}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <div className="font-semibold text-[#0B1C30]">
                        {r.penugasan.aktif} aktif / {r.penugasan.selesai} selesai
                      </div>
                      <div className="text-gray-500 mt-0.5">
                        Rata progres: <strong className="text-[#0F5132]">{r.penugasan.rata_progres}%</strong>
                        {r.penugasan.terlambat > 0 && (
                          <span className="ml-2 text-red-600 font-bold">({r.penugasan.terlambat} lewat tenggat)</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <WorkloadPill
                        kategori={r.beban_kerja.kategori}
                        indeks={r.beban_kerja.indeks}
                        isOverload={r.beban_kerja.is_overload}
                      />
                      <div className="w-28 h-1.5 bg-gray-100 rounded-full mt-1.5 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            r.beban_kerja.is_overload ? 'bg-red-600' : 'bg-[#0F5132]'
                          }`}
                          style={{ width: `${Math.min(100, r.beban_kerja.indeks)}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <div className="font-semibold text-[#0F5132]">{r.logbook.tervalidasi} tervalidasi</div>
                      <div className="text-gray-500">
                        Total {r.logbook.total} ({r.logbook.diajukan} diajukan)
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <div className="font-semibold text-[#0B1C30]">{r.presensi.persentase_event}% event</div>
                      <div className="text-gray-500">
                        {r.presensi.sesi_lengkap}/{r.presensi.total_sesi} sesi lengkap
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleOpenDetail(r.id_pengguna)}
                        className="px-3 py-1.5 rounded-lg border border-[#0F5132] text-[#0F5132] hover:bg-[#0F5132] hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Detail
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
      {detailData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#0F5132]">
                  DRILL-DOWN KINERJA PEGAWAI
                </span>
                <h3 className="text-lg font-bold text-[#0B1C30]">
                  {detailData.pegawai ? detailData.pegawai.nama : 'Memuat Detail...'}
                </h3>
                {detailData.pegawai && (
                  <p className="text-xs text-gray-500">
                    {detailData.pegawai.nama_jabatan} • {detailData.pegawai.nama_unit} • Periode: {detailData.periode}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailData(null)}
                className="w-8 h-8 rounded-lg hover:bg-gray-100 text-gray-500 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {detailLoading || detailData.loading ? (
              <div className="p-10 text-center text-sm text-gray-500">Memuat rincian kinerja pegawai...</div>
            ) : detailData.error ? (
              <div className="p-8 text-center text-sm text-red-700">{detailData.error}</div>
            ) : (
              <>
                <div className="px-6 pt-3 border-b border-gray-100 flex gap-2">
                  {[
                    { id: 'penugasan', label: `Penugasan (${detailData.penugasan?.length || 0})` },
                    { id: 'logbook', label: `Logbook (${detailData.logbook?.length || 0})` },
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
                          : 'border-transparent text-gray-500 hover:text-gray-800'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="p-6 overflow-y-auto flex-1">
                  {detailTab === 'penugasan' &&
                    (detailData.penugasan?.length ? (
                      <div className="flex flex-col gap-3">
                        {detailData.penugasan.map((t) => (
                          <div key={t.id_penugasan} className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/50">
                            <div className="flex justify-between gap-2">
                              <span className="text-xs font-bold text-[#0F5132]">
                                #PN-{String(t.id_penugasan).padStart(3, '0')} • Prioritas {t.prioritas}
                              </span>
                              <span className="text-xs font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-900">
                                {t.status} ({t.persen_progres || 0}%)
                              </span>
                            </div>
                            <p className="text-sm font-medium text-[#0B1C30] mt-1">{t.deskripsi}</p>
                            <p className="text-xs text-gray-500 mt-1">
                              Tenggat: {formatDate(t.tenggat)} • Pemberi: {t.nama_pemberi || '-'}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500 text-center py-6">Tidak ada penugasan pada periode ini.</p>
                    ))}

                  {detailTab === 'logbook' &&
                    (detailData.logbook?.length ? (
                      <div className="flex flex-col gap-3">
                        {detailData.logbook.map((lb) => (
                          <div key={lb.id_logbook} className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/50">
                            <div className="flex justify-between gap-2">
                              <span className="text-xs font-bold text-[#0F5132]">
                                {formatDate(lb.tgl_kegiatan)} • {lb.kategori}
                              </span>
                              <span className="text-xs font-bold px-2 py-0.5 rounded bg-sky-100 text-sky-900">
                                {lb.statusLabel}
                              </span>
                            </div>
                            <p className="text-sm font-medium text-[#0B1C30] mt-1">{lb.uraian}</p>
                            {lb.nama_validator && (
                              <p className="text-xs text-emerald-700 mt-1">
                                Validator: {lb.nama_validator} ({formatDate(lb.waktu_validasi)})
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500 text-center py-6">Tidak ada entri logbook pada periode ini.</p>
                    ))}

                  {detailTab === 'presensi' &&
                    (detailData.presensi?.length ? (
                      <table className="w-full text-xs">
                        <thead className="bg-gray-50 text-left font-bold text-gray-600">
                          <tr>
                            <th className="p-2.5">Tanggal</th>
                            <th className="p-2.5">Mode</th>
                            <th className="p-2.5">Status Sesi</th>
                            <th className="p-2.5">Event</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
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
                      <p className="text-sm text-gray-500 text-center py-6">Tidak ada data presensi pada periode ini.</p>
                    ))}

                  {detailTab === 'disiplin' &&
                    (detailData.pelanggaran?.length ? (
                      <div className="flex flex-col gap-3">
                        {detailData.pelanggaran.map((d) => (
                          <div key={d.id_pelanggaran} className="p-3.5 rounded-xl border border-red-200 bg-red-50/40">
                            <div className="flex justify-between">
                              <span className="text-xs font-bold text-red-800">{d.jenis_pelanggaran}</span>
                              <span className="text-xs text-gray-500">{formatDate(d.tgl_kejadian)}</span>
                            </div>
                            <p className="text-xs text-gray-700 mt-1">{d.uraian}</p>
                            <p className="text-[11px] text-gray-500 mt-1">Pencatat: {d.nama_pencatat || '-'}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500 text-center py-6">Tidak ada catatan pelanggaran disiplin.</p>
                    ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

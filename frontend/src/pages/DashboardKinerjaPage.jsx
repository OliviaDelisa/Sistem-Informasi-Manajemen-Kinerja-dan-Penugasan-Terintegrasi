import React, { useState, useEffect, useCallback } from 'react';
import { fetchDashboardData } from '../services/kinerjaApi';

function formatDate(val) {
  if (!val) return '-';
  return String(val).slice(0, 10);
}

function formatDateTime(val) {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function WorkloadBadge({ kategori, isOverload }) {
  if (isOverload || kategori === 'Overload') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-800 border border-red-200">
        Overload
      </span>
    );
  }
  const map = {
    Padat: 'bg-amber-100 text-amber-800 border-amber-200',
    Optimal: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    Ringan: 'bg-sky-100 text-sky-800 border-sky-200',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${map[kategori] || map.Optimal}`}>
      {kategori || 'Ringan'}
    </span>
  );
}

export default function DashboardKinerjaPage({ user, onNavigate }) {
  const [periode, setPeriode] = useState('all');
  const [customMonth, setCustomMonth] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [drilldownModal, setDrilldownModal] = useState(null);

  const loadDashboard = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError('');
    try {
      const params = periode === 'month' && customMonth ? { periode: customMonth } : {};
      const res = await fetchDashboardData(user.id, params);
      setData(res);
    } catch (err) {
      setError(err.message || 'Data dashboard gagal dimuat');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [user?.id, periode, customMonth]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const openDrilldown = (title, type, items) => {
    setDrilldownModal({ title, type, items: items || [] });
  };

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto w-full flex flex-col gap-6">
      {/* Header & Filter Periode */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold tracking-wider uppercase px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#0F5132]">
              UC-03 • Monitoring Kinerja
            </span>
            {data?.periode && (
              <span className="text-xs text-gray-500 font-medium">Periode: {data.periode}</span>
            )}
          </div>
          <h1 className="text-2xl font-bold text-[#0B1C30] mt-1.5">
            {user?.roleKey === 'superadmin' ? 'Dashboard Monitoring Sistem' : 'Dashboard Monitoring Kinerja'}
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {data?.scopeLabel || 'Ringkasan capaian kinerja, penugasan, logbook, dan presensi sesuai hak akses.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={periode}
            onChange={(e) => {
              const val = e.target.value;
              setPeriode(val);
              if (val === 'month' && !customMonth) {
                const now = new Date();
                setCustomMonth(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
              }
            }}
            className="px-3 py-2 rounded-xl border border-gray-300 bg-white text-sm text-[#0B1C30] font-medium focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30"
          >
            <option value="all">Semua Periode</option>
            <option value="month">Pilih Bulan (YYYY-MM)</option>
          </select>

          {periode === 'month' && (
            <input
              type="month"
              value={customMonth}
              onChange={(e) => setCustomMonth(e.target.value)}
              className="px-3 py-2 rounded-xl border border-gray-300 bg-white text-sm text-[#0B1C30] font-medium focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30"
            />
          )}

          <button
            type="button"
            onClick={loadDashboard}
            className="px-4 py-2 rounded-xl bg-[#0F5132] hover:bg-[#14532D] text-white text-sm font-semibold shadow-2xs transition-colors cursor-pointer"
          >
            Muat Ulang
          </button>
        </div>
      </div>

      {/* Loading State */}
      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white rounded-2xl border border-gray-200 p-5 animate-pulse">
              <div className="h-3 w-24 bg-gray-200 rounded mb-3" />
              <div className="h-8 w-16 bg-gray-200 rounded mb-2" />
              <div className="h-3 w-36 bg-gray-100 rounded" />
            </div>
          ))}
        </div>
      )}

      {/* Error State (Exception Flow UC-03) */}
      {!loading && error && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-8 text-center flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-red-100 text-red-700 flex items-center justify-center text-xl font-bold">
            !
          </div>
          <h2 className="text-lg font-bold text-red-900">Data dashboard gagal dimuat</h2>
          <p className="text-sm text-red-700 max-w-md">{error}</p>
          <button
            type="button"
            onClick={loadDashboard}
            className="mt-1 px-5 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#14532D] text-white text-sm font-semibold cursor-pointer"
          >
            Reload Dashboard
          </button>
        </div>
      )}

      {/* Empty State (Exception Flow UC-03) */}
      {!loading && !error && data?.isEmpty && (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center flex flex-col items-center gap-2">
          <div className="w-14 h-14 rounded-2xl bg-[#DCFCE7] text-[#0F5132] flex items-center justify-center text-2xl font-bold">
            0
          </div>
          <h2 className="text-lg font-bold text-[#0B1C30]">Belum ada data</h2>
          <p className="text-sm text-gray-500 max-w-md">
            Belum ada catatan kinerja, penugasan, logbook, atau presensi pada periode <strong>{data.periode}</strong>.
          </p>
          {periode === 'month' && (
            <button
              type="button"
              onClick={() => setPeriode('all')}
              className="mt-2 px-4 py-2 rounded-xl border border-[#0F5132] text-[#0F5132] hover:bg-[#DCFCE7]/50 text-xs font-semibold cursor-pointer"
            >
              Tampilkan Semua Periode
            </button>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* SUPERADMIN DASHBOARD VIEW                                    */}
      {/* ============================================================ */}
      {!loading && !error && data && !data.isEmpty && data.roleKey === 'superadmin' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => openDrilldown('Daftar Akun Aktif', 'akun', data.drilldown?.akunAktif)}
              className="bg-white rounded-2xl border border-gray-200 hover:border-[#0F5132] p-5 text-left transition-all shadow-2xs cursor-pointer"
            >
              <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Akun Aktif / Nonaktif</span>
              <div className="text-3xl font-extrabold text-[#0F5132] mt-2">
                {data.systemSummary.akunAktif}{' '}
                <span className="text-base font-semibold text-gray-400">/ {data.systemSummary.akunNonaktif}</span>
              </div>
              <p className="text-xs text-gray-500 mt-1.5">
                Total {data.systemSummary.totalAkun} akun • Klik untuk detail
              </p>
            </button>

            <button
              type="button"
              onClick={() => openDrilldown('Daftar Kepanitiaan', 'kepanitiaan', data.drilldown?.kepanitiaan)}
              className="bg-white rounded-2xl border border-gray-200 hover:border-[#0F5132] p-5 text-left transition-all shadow-2xs cursor-pointer"
            >
              <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Kepanitiaan Aktif</span>
              <div className="text-3xl font-extrabold text-[#0B1C30] mt-2">{data.systemSummary.kepanitiaanAktif}</div>
              <p className="text-xs text-gray-500 mt-1.5">
                Total {data.systemSummary.kepanitiaanTotal} kepanitiaan ({data.systemSummary.kepanitiaanSelesai} selesai)
              </p>
            </button>

            <button
              type="button"
              onClick={() => openDrilldown('Riwayat Impor Presensi', 'impor', data.drilldown?.imporPresensi)}
              className="bg-white rounded-2xl border border-gray-200 hover:border-[#0F5132] p-5 text-left transition-all shadow-2xs cursor-pointer"
            >
              <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Impor Presensi Terakhir</span>
              <div className="text-xl font-extrabold text-[#0B1C30] mt-2 truncate">
                {data.systemSummary.imporTerakhir ? data.systemSummary.imporTerakhir.periode : 'Belum ada'}
              </div>
              <p className="text-xs text-gray-500 mt-1.5 truncate">
                {data.systemSummary.imporTerakhir
                  ? `${data.systemSummary.imporTerakhir.baris_berhasil} berhasil, ${data.systemSummary.imporTerakhir.baris_gagal} gagal`
                  : 'Belum ada impor presensi'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => openDrilldown('Aktivitas Audit Terbaru', 'audit', data.drilldown?.auditTrail)}
              className="bg-white rounded-2xl border border-gray-200 hover:border-[#0F5132] p-5 text-left transition-all shadow-2xs cursor-pointer"
            >
              <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Aktivitas Audit Trail</span>
              <div className="text-3xl font-extrabold text-[#0F5132] mt-2">{data.recentAudit?.length || 0}</div>
              <p className="text-xs text-gray-500 mt-1.5">Log transaksi terbaru • Klik untuk detail</p>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Distribusi Role */}
            <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-[#0B1C30]">Distribusi Pengguna per Role</h2>
                <span className="text-xs text-gray-500">
                  {data.systemSummary.totalUnit} Unit • {data.systemSummary.totalJabatan} Jabatan
                </span>
              </div>
              <div className="flex flex-col gap-3">
                {(data.usersByRole || []).map((r) => {
                  const maxVal = Math.max(1, ...(data.usersByRole || []).map((x) => x.total));
                  const pct = Math.round((r.total / maxVal) * 100);
                  return (
                    <div key={r.roleId} className="flex flex-col gap-1">
                      <div className="flex justify-between text-xs font-semibold text-gray-700">
                        <span>{r.roleName}</span>
                        <span className="text-[#0F5132]">{r.total} akun</span>
                      </div>
                      <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
                        <div className="h-full bg-[#0F5132] rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Audit Trail Terbaru */}
            <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-[#0B1C30]">Aktivitas Terbaru (Audit Trail)</h2>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('Audit Trail')}
                    className="text-xs font-bold text-[#0F5132] hover:underline cursor-pointer"
                  >
                    Buka Audit Trail Lengkap →
                  </button>
                )}
              </div>
              {(!data.recentAudit || data.recentAudit.length === 0) ? (
                <p className="text-sm text-gray-500 py-8 text-center">Belum ada aktivitas audit tercatat.</p>
              ) : (
                <div className="divide-y divide-gray-100 max-h-80 overflow-y-auto">
                  {data.recentAudit.map((a) => (
                    <div key={a.id_aktivitas} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-[#0F5132] text-[10px] font-bold">
                            {a.jenis_aktivitas}
                          </span>
                          <span className="text-xs font-semibold text-[#0B1C30] truncate">
                            {a.nama_pengguna || 'Sistem'}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{a.keterangan || a.objek_diubah}</p>
                      </div>
                      <span className="text-[11px] text-gray-400 shrink-0">{formatDateTime(a.waktu)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* NON-SUPERADMIN DASHBOARD VIEW                                */}
      {/* ============================================================ */}
      {!loading && !error && data && !data.isEmpty && data.roleKey !== 'superadmin' && (
        <>
          {/* Summary Cards (Clickable for Drill-Down) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => openDrilldown('Rincian Seluruh Penugasan', 'penugasan', data.drilldown?.penugasan)}
              className="bg-white rounded-2xl border border-gray-200 hover:border-[#0F5132] p-5 text-left transition-all shadow-2xs cursor-pointer"
            >
              <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Total Penugasan</span>
              <div className="text-3xl font-extrabold text-[#0B1C30] mt-2">{data.penugasanSummary.total}</div>
              <p className="text-xs text-[#0F5132] font-semibold mt-1.5">
                {data.penugasanSummary.selesai} selesai • Rata progres {data.penugasanSummary.rataProgres}%
              </p>
              <span className="text-[11px] text-gray-400 block mt-1">Klik untuk drill-down →</span>
            </button>

            <button
              type="button"
              onClick={() =>
                openDrilldown(
                  'Penugasan Aktif / Dalam Pengerjaan',
                  'penugasan',
                  (data.drilldown?.penugasan || []).filter((t) =>
                    ['Ditugaskan', 'Diterima', 'Dikerjakan'].includes(t.status),
                  ),
                )
              }
              className="bg-white rounded-2xl border border-gray-200 hover:border-[#0F5132] p-5 text-left transition-all shadow-2xs cursor-pointer"
            >
              <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Penugasan Aktif</span>
              <div className="text-3xl font-extrabold text-amber-700 mt-2">{data.penugasanSummary.aktif}</div>
              <p className="text-xs text-gray-500 mt-1.5">
                {data.penugasanSummary.mendekatiTenggat} mendekati / lewat tenggat (≤ 7 hari)
              </p>
              <span className="text-[11px] text-gray-400 block mt-1">Klik untuk drill-down →</span>
            </button>

            <button
              type="button"
              onClick={() => openDrilldown('Rincian Logbook Kegiatan', 'logbook', data.drilldown?.logbook)}
              className="bg-white rounded-2xl border border-gray-200 hover:border-[#0F5132] p-5 text-left transition-all shadow-2xs cursor-pointer"
            >
              <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Logbook Tervalidasi</span>
              <div className="text-3xl font-extrabold text-[#0F5132] mt-2">
                {data.logbookSummary.perStatus?.Tervalidasi || 0}
                <span className="text-base font-semibold text-gray-400"> / {data.logbookSummary.total}</span>
              </div>
              <p className="text-xs text-gray-500 mt-1.5">
                {data.logbookSummary.perStatus?.Diajukan || 0} diajukan •{' '}
                {data.logbookSummary.perStatus?.['Perlu Perbaikan'] || 0} perlu perbaikan
              </p>
              <span className="text-[11px] text-gray-400 block mt-1">Klik untuk drill-down →</span>
            </button>

            <button
              type="button"
              onClick={() => openDrilldown('Rincian Sesi Presensi', 'presensi', data.drilldown?.presensi)}
              className="bg-white rounded-2xl border border-gray-200 hover:border-[#0F5132] p-5 text-left transition-all shadow-2xs cursor-pointer"
            >
              <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Kehadiran Presensi</span>
              <div className="text-3xl font-extrabold text-[#0B1C30] mt-2">
                {data.presensiSummary.rataKehadiranEvent}%
              </div>
              <p className="text-xs text-gray-500 mt-1.5">
                {data.presensiSummary.totalSesi} sesi ({data.presensiSummary.sesiSelesai} selesai)
              </p>
              <span className="text-[11px] text-gray-400 block mt-1">Klik untuk drill-down →</span>
            </button>
          </div>

          {/* Grafik Distribusi Penugasan & Status Logbook */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs">
              <h2 className="text-base font-bold text-[#0B1C30] mb-4">Distribusi Penugasan per Status</h2>
              <div className="flex flex-col gap-3">
                {Object.entries(data.penugasanSummary.perStatus || {}).map(([st, count]) => {
                  const maxCount = Math.max(1, ...Object.values(data.penugasanSummary.perStatus || {}));
                  const pct = Math.round((count / maxCount) * 100);
                  const barColor =
                    st === 'Selesai' || st === 'Diverifikasi'
                      ? 'bg-[#0F5132]'
                      : st === 'Ditolak' || st === 'Dibatalkan'
                      ? 'bg-red-500'
                      : st === 'Ditugaskan'
                      ? 'bg-amber-500'
                      : 'bg-sky-600';
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() =>
                        openDrilldown(
                          `Penugasan Status: ${st}`,
                          'penugasan',
                          (data.drilldown?.penugasan || []).filter((t) => t.status === st),
                        )
                      }
                      className="flex flex-col gap-1 text-left group cursor-pointer"
                    >
                      <div className="flex justify-between text-xs font-semibold text-gray-700 group-hover:text-[#0F5132]">
                        <span>{st}</span>
                        <span>{count}</span>
                      </div>
                      <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs flex flex-col justify-between gap-5">
              <div>
                <h2 className="text-base font-bold text-[#0B1C30] mb-4">Status Logbook Kinerja</h2>
                <div className="grid grid-cols-2 gap-3">
                  {Object.entries(data.logbookSummary.perStatus || {}).map(([st, count]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() =>
                        openDrilldown(
                          `Logbook Status: ${st}`,
                          'logbook',
                          (data.drilldown?.logbook || []).filter((lb) => lb.statusLabel === st),
                        )
                      }
                      className="p-3.5 rounded-xl border border-gray-200 hover:border-[#0F5132] bg-gray-50/70 text-left cursor-pointer"
                    >
                      <span className="text-xs font-semibold text-gray-500">{st}</span>
                      <div className="text-2xl font-extrabold text-[#0B1C30] mt-1">{count}</div>
                    </button>
                  ))}
                </div>
              </div>

              {data.trenBulanan && data.trenBulanan.length > 0 && (
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-3">
                    Tren Aktivitas Bulanan (Penugasan & Logbook)
                  </h3>
                  <div className="grid grid-cols-6 gap-2 items-end h-28 pt-2 border-b border-gray-100">
                    {data.trenBulanan.map((item) => {
                      const maxVal = Math.max(
                        1,
                        ...data.trenBulanan.map((x) => Math.max(x.penugasan, x.logbook)),
                      );
                      const hTask = Math.max(8, Math.round((item.penugasan / maxVal) * 100));
                      const hLb = Math.max(8, Math.round((item.logbook / maxVal) * 100));
                      return (
                        <div key={item.bulan} className="flex flex-col items-center gap-1 h-full justify-end">
                          <div className="flex items-end gap-1 h-20">
                            <div
                              title={`Penugasan: ${item.penugasan}`}
                              className="w-3 bg-[#0F5132] rounded-t"
                              style={{ height: `${hTask}%` }}
                            />
                            <div
                              title={`Logbook: ${item.logbook}`}
                              className="w-3 bg-emerald-400 rounded-t"
                              style={{ height: `${hLb}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-semibold text-gray-500">{item.bulan.slice(5)}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-4 mt-2 text-[11px] text-gray-500">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#0F5132]" /> Penugasan
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400" /> Logbook
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Tabel Ringkas Kinerja Pegawai (untuk pimpinan) */}
          {['dekan', 'kepalaKantor', 'kasi'].includes(data.roleKey) && data.distribusiPegawai?.length > 0 && (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-[#0B1C30]">Ringkasan Kinerja & Beban Kerja Pegawai</h2>
                  <p className="text-xs text-gray-500">
                    Menampilkan {data.distribusiPegawai.length} pegawai dalam lingkup wewenang Anda.
                  </p>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('rekap')}
                    className="px-3.5 py-2 rounded-xl bg-[#DCFCE7] text-[#0F5132] hover:bg-[#BBF7D0] text-xs font-bold cursor-pointer"
                  >
                    Buka Rekap Lengkap →
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs font-bold text-gray-500 uppercase">
                    <tr>
                      <th className="px-5 py-3">Pegawai</th>
                      <th className="px-4 py-3">Unit / Jabatan</th>
                      <th className="px-4 py-3 text-center">Tugas Aktif</th>
                      <th className="px-4 py-3 text-center">Progres</th>
                      <th className="px-4 py-3 text-center">Logbook Valid</th>
                      <th className="px-4 py-3 text-center">Beban Kerja</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.distribusiPegawai.map((emp) => (
                      <tr key={emp.id_pengguna} className="hover:bg-gray-50/70">
                        <td className="px-5 py-3 font-semibold text-[#0B1C30]">{emp.nama}</td>
                        <td className="px-4 py-3 text-xs text-gray-600">
                          <div>{emp.jabatan}</div>
                          <div className="text-gray-400">{emp.unit}</div>
                        </td>
                        <td className="px-4 py-3 text-center font-semibold">{emp.tugas_aktif}</td>
                        <td className="px-4 py-3 text-center">
                          <span className="font-semibold text-[#0F5132]">{emp.rata_progres}%</span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          {emp.logbook_tervalidasi} / {emp.total_logbook}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <WorkloadBadge kategori={emp.kategori_beban} isOverload={emp.is_overload} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Drill-down Modal */}
      {drilldownModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#0F5132]">
                  DRILL-DOWN DASHBOARD
                </span>
                <h3 className="text-lg font-bold text-[#0B1C30]">
                  {drilldownModal.title} ({drilldownModal.items.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDrilldownModal(null)}
                className="w-8 h-8 rounded-lg hover:bg-gray-100 text-gray-500 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1">
              {drilldownModal.items.length === 0 ? (
                <p className="text-center text-sm text-gray-500 py-8">Belum ada data pada kategori ini.</p>
              ) : drilldownModal.type === 'penugasan' ? (
                <div className="flex flex-col gap-3">
                  {drilldownModal.items.map((t) => (
                    <div key={t.id_penugasan} className="p-4 rounded-xl border border-gray-200 bg-gray-50/50">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[#0F5132]">
                          #PN-{String(t.id_penugasan).padStart(3, '0')} • {t.nama_penerima} ({t.unit_penerima})
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-900">
                          {t.status} ({t.persen_progres || 0}%)
                        </span>
                      </div>
                      <p className="text-sm text-[#0B1C30] font-medium mt-1">{t.deskripsi}</p>
                      <p className="text-xs text-gray-500 mt-1">
                        Prioritas: <strong>{t.prioritas}</strong> • Tenggat: <strong>{formatDate(t.tenggat)}</strong> •
                        Pemberi: {t.nama_pemberi}
                      </p>
                    </div>
                  ))}
                </div>
              ) : drilldownModal.type === 'logbook' ? (
                <div className="flex flex-col gap-3">
                  {drilldownModal.items.map((lb) => (
                    <div key={lb.id_logbook} className="p-4 rounded-xl border border-gray-200 bg-gray-50/50">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[#0F5132]">
                          {formatDate(lb.tgl_kegiatan)} • {lb.nama_pegawai}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-900">
                          {lb.statusLabel || lb.status}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[#0B1C30] mt-1">{lb.judul || lb.kategori}</p>
                      <p className="text-xs text-gray-600 mt-0.5">{lb.uraian}</p>
                    </div>
                  ))}
                </div>
              ) : drilldownModal.type === 'presensi' ? (
                <table className="w-full text-xs">
                  <thead className="bg-gray-50 text-left font-bold text-gray-600">
                    <tr>
                      <th className="p-2.5">Tanggal</th>
                      <th className="p-2.5">Pegawai</th>
                      <th className="p-2.5">Unit</th>
                      <th className="p-2.5">Mode</th>
                      <th className="p-2.5">Status</th>
                      <th className="p-2.5">Event</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {drilldownModal.items.map((pr) => (
                      <tr key={pr.id_presensi}>
                        <td className="p-2.5">{formatDate(pr.tgl_sesi)}</td>
                        <td className="p-2.5 font-semibold">{pr.nama_pegawai}</td>
                        <td className="p-2.5">{pr.unit}</td>
                        <td className="p-2.5">{pr.mode_kerja}</td>
                        <td className="p-2.5">{pr.status_sesi}</td>
                        <td className="p-2.5">
                          {pr.event_selesai}/{pr.event_wajib}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : drilldownModal.type === 'akun' ? (
                <table className="w-full text-xs">
                  <thead className="bg-gray-50 text-left font-bold text-gray-600">
                    <tr>
                      <th className="p-2.5">Nama</th>
                      <th className="p-2.5">Username</th>
                      <th className="p-2.5">Role</th>
                      <th className="p-2.5">Jabatan</th>
                      <th className="p-2.5">Unit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {drilldownModal.items.map((a) => (
                      <tr key={a.id_pengguna}>
                        <td className="p-2.5 font-semibold">{a.nama}</td>
                        <td className="p-2.5">{a.username}</td>
                        <td className="p-2.5">{a.nama_role}</td>
                        <td className="p-2.5">{a.nama_jabatan}</td>
                        <td className="p-2.5">{a.nama_unit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : drilldownModal.type === 'kepanitiaan' ? (
                <div className="flex flex-col gap-2.5">
                  {drilldownModal.items.map((k) => (
                    <div key={k.id_kepanitiaan} className="p-3.5 rounded-xl border border-gray-200">
                      <div className="flex justify-between">
                        <span className="font-bold text-sm text-[#0B1C30]">{k.nama_kegiatan}</span>
                        <span className="text-xs font-bold px-2 py-0.5 rounded bg-emerald-100 text-[#0F5132]">
                          {k.status_kepanitiaan}
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 mt-1">
                        Periode: {formatDate(k.periode_mulai)} s.d. {formatDate(k.periode_selesai)} • {k.jumlah_anggota}{' '}
                        anggota
                      </p>
                    </div>
                  ))}
                </div>
              ) : drilldownModal.type === 'impor' ? (
                <div className="flex flex-col gap-2.5">
                  {drilldownModal.items.map((im) => (
                    <div key={im.id_impor} className="p-3.5 rounded-xl border border-gray-200">
                      <div className="font-bold text-sm text-[#0B1C30]">{im.nama_berkas}</div>
                      <p className="text-xs text-gray-500 mt-1">
                        Periode: {im.periode} • Berhasil: {im.baris_berhasil} • Gagal: {im.baris_gagal} •{' '}
                        {formatDateTime(im.waktu_impor)}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {drilldownModal.items.map((a) => (
                    <div key={a.id_aktivitas} className="p-3.5 rounded-xl border border-gray-200">
                      <div className="flex justify-between">
                        <span className="font-bold text-xs text-[#0F5132]">{a.jenis_aktivitas}</span>
                        <span className="text-xs text-gray-400">{formatDateTime(a.waktu)}</span>
                      </div>
                      <p className="text-xs text-[#0B1C30] mt-1">{a.keterangan || a.objek_diubah}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

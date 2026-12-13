import { useState, useEffect, useCallback } from 'react';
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

function getInitials(name = '') {
  return (
    name
      .split(' ')
      .filter((w) => w && !w.includes('.'))
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || 'PG'
  );
}

function WorkloadBadge({ kategori, isOverload }) {
  if (isOverload || kategori === 'Overload') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
        Overload
      </span>
    );
  }
  const map = {
    Padat: 'bg-amber-50 text-amber-700 border-amber-200',
    Optimal: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Ringan: 'bg-sky-50 text-sky-700 border-sky-200',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${map[kategori] || map.Optimal}`}>
      {kategori || 'Ringan'}
    </span>
  );
}

function DonutChart({ segments, centerValue, centerLabel }) {
  const total = segments.reduce((sum, s) => sum + (Number(s.value) || 0), 0);
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  let offsetAcc = 0;

  return (
    <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
      <svg className="w-full h-full -rotate-90" viewBox="0 0 128 128">
        <circle cx="64" cy="64" r={radius} fill="none" stroke="#F1F5F9" strokeWidth="14" />
        {total > 0 &&
          segments.map((seg) => {
            const val = Number(seg.value) || 0;
            if (val <= 0) return null;
            const length = (val / total) * circumference;
            const dashOffset = -offsetAcc;
            offsetAcc += length;
            return (
              <circle
                key={seg.label}
                cx="64"
                cy="64"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth="14"
                strokeDasharray={`${length} ${circumference}`}
                strokeDashoffset={dashOffset}
                strokeLinecap="butt"
              />
            );
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
        <span className="text-2xl font-extrabold text-slate-900 leading-none">
          {centerValue}
        </span>
        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mt-1">
          {centerLabel}
        </span>
      </div>
    </div>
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
    if (user?.roleKey === 'dosen') return;
    loadDashboard();
  }, [loadDashboard, user?.roleKey]);

  if (user?.roleKey === 'dosen') {
    return (
      <div className="p-10 max-w-2xl mx-auto text-center flex flex-col items-center gap-3">
        <h2 className="text-lg font-bold text-slate-900">Halaman Dashboard tidak tersedia untuk Dosen</h2>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('kepanitiaan')}
            className="px-4 py-2 rounded-xl bg-[#0F5132] hover:bg-[#146c43] text-white text-xs font-semibold cursor-pointer"
          >
            Buka Kepanitiaan
          </button>
        )}
      </div>
    );
  }

  const openDrilldown = (title, type, items) => {
    setDrilldownModal({ title, type, items: items || [] });
  };

  const statusColorHex = (st) => {
    if (st === 'Selesai' || st === 'Diverifikasi') return '#0F5132';
    if (st === 'Ditolak' || st === 'Dibatalkan') return '#E11D48';
    if (st === 'Ditugaskan') return '#F59E0B';
    return '#0284C7';
  };

  return (
    <div data-work-page className="admin-page-spacing p-6 md:p-8 max-w-7xl mx-auto w-full flex flex-col gap-6">
      {/* Clean Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            {user?.roleKey === 'superadmin' ? 'Dashboard Sistem' : 'Dashboard Kinerja'}
          </h1>
          {data?.periode && (
            <span className="text-[11.5px] font-medium text-slate-500">Periode: {data.periode}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            className="h-8.5 px-3 rounded-xl border border-slate-200 bg-white text-[11.5px] font-semibold text-slate-700 focus:outline-none focus:border-[#0F5132]"
          >
            <option value="all">Semua Periode</option>
            <option value="month">Per Bulan</option>
          </select>

          {periode === 'month' && (
            <input
              type="month"
              value={customMonth}
              onChange={(e) => setCustomMonth(e.target.value)}
              className="h-8.5 px-3 rounded-xl border border-slate-200 bg-white text-[11.5px] font-semibold text-slate-700 focus:outline-none focus:border-[#0F5132]"
            />
          )}
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white rounded-2xl border border-slate-200/80 p-5 animate-pulse">
              <div className="h-9 w-9 bg-slate-100 rounded-xl mb-4" />
              <div className="h-3 w-24 bg-slate-100 rounded mb-2" />
              <div className="h-7 w-16 bg-slate-200 rounded" />
            </div>
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-8 text-center flex flex-col items-center gap-3">
          <h2 className="text-base font-bold text-rose-900">Gagal memuat dashboard</h2>
          <p className="text-xs text-rose-700 max-w-md">{error}</p>
          <button
            type="button"
            onClick={loadDashboard}
            className="px-4 py-2 rounded-xl bg-[#0F5132] text-white text-xs font-bold cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && data?.isEmpty && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-12 text-center flex flex-col items-center gap-2">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-[#0F5132] flex items-center justify-center text-lg font-extrabold">
            0
          </div>
          <h2 className="text-base font-bold text-slate-900">Belum ada data pada periode {data.periode}</h2>
          {periode === 'month' && (
            <button
              type="button"
              onClick={() => setPeriode('all')}
              className="mt-2 px-4 py-2 rounded-xl border border-[#0F5132] text-[#0F5132] hover:bg-emerald-50 text-xs font-semibold cursor-pointer"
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
              onClick={() => openDrilldown('Akun Aktif', 'akun', data.drilldown?.akunAktif)}
              className="group bg-white rounded-2xl border border-slate-200/80 hover:border-emerald-300 hover:shadow-md p-5 text-left transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Akun Pengguna</span>
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center">
                  <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                  </svg>
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 mt-2.5 tabular-nums">
                {data.systemSummary.akunAktif}
                <span className="text-sm font-semibold text-slate-400"> / {data.systemSummary.totalAkun}</span>
              </div>
              <p className="text-xs text-emerald-700 font-medium mt-1.5">
                {data.systemSummary.akunNonaktif} nonaktif
              </p>
            </button>

            <button
              type="button"
              onClick={() => openDrilldown('Daftar Kepanitiaan', 'kepanitiaan', data.drilldown?.kepanitiaan)}
              className="group bg-white rounded-2xl border border-slate-200/80 hover:border-emerald-300 hover:shadow-md p-5 text-left transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Kepanitiaan Aktif</span>
                <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center">
                  <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="4" width="18" height="18" rx="2" />
                    <line x1="16" y1="2" x2="16" y2="6" />
                    <line x1="8" y1="2" x2="8" y2="6" />
                    <line x1="3" y1="10" x2="21" y2="10" />
                  </svg>
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 mt-2.5 tabular-nums">
                {data.systemSummary.kepanitiaanAktif}
              </div>
              <p className="text-xs text-slate-500 mt-1.5">
                {data.systemSummary.kepanitiaanSelesai} selesai dari {data.systemSummary.kepanitiaanTotal}
              </p>
            </button>

            <button
              type="button"
              onClick={() => openDrilldown('Penugasan Kepanitiaan Masuk', 'penugasanKepanitiaan', data.drilldown?.penugasanKepanitiaan)}
              className="group bg-white rounded-2xl border border-slate-200/80 hover:border-emerald-300 hover:shadow-md p-5 text-left transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Penugasan Kepanitiaan</span>
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                  <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                    <rect x="8" y="2" width="8" height="4" rx="1" />
                    <path d="M9 12h6M9 16h4" />
                  </svg>
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 mt-2.5 tabular-nums">
                {data.penugasanKepanitiaanSummary?.totalUndangan ?? 0}
              </div>
              <p className="text-xs text-amber-700 font-medium mt-1.5 truncate">
                {data.penugasanKepanitiaanSummary?.menunggu ?? 0} menunggu ·{' '}
                {data.penugasanKepanitiaanSummary?.diterima ?? 0} diterima
              </p>
            </button>

            <button
              type="button"
              onClick={() => openDrilldown('Audit Trail', 'audit', data.drilldown?.auditTrail)}
              className="group bg-white rounded-2xl border border-slate-200/80 hover:border-emerald-300 hover:shadow-md p-5 text-left transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Log Aktivitas</span>
                <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center">
                  <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                  </svg>
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 mt-2.5 tabular-nums">
                {data.recentAudit?.length || 0}
              </div>
              <p className="text-xs text-slate-500 mt-1.5">Aktivitas terbaru</p>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Distribusi Role */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs">
              <div className="flex items-center justify-between mb-5">
                <h2 className="text-sm font-bold text-slate-900">Distribusi Pengguna</h2>
                <span className="text-xs font-medium text-slate-400">
                  {data.systemSummary.totalUnit} Unit · {data.systemSummary.totalJabatan} Jabatan
                </span>
              </div>
              <div className="flex flex-col gap-3.5">
                {(data.usersByRole || []).map((r) => {
                  const totalAll = Math.max(1, (data.usersByRole || []).reduce((s, x) => s + x.total, 0));
                  const pct = Math.round((r.total / totalAll) * 100);
                  return (
                    <div key={r.roleId} className="flex flex-col gap-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-slate-700">{r.roleName}</span>
                        <span className="font-bold text-slate-900">
                          {r.total} <span className="text-slate-400 font-normal">({pct}%)</span>
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[#0F5132] to-emerald-500 rounded-full transition-all"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Audit Trail Terbaru */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-bold text-slate-900">Aktivitas Sistem Terbaru</h2>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('Audit Trail')}
                    className="text-xs font-bold text-[#0F5132] hover:underline cursor-pointer"
                  >
                    Lihat Semua →
                  </button>
                )}
              </div>
              {!data.recentAudit || data.recentAudit.length === 0 ? (
                <p className="text-xs text-slate-400 py-10 text-center">Belum ada aktivitas tercatat.</p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto pr-1">
                  {data.recentAudit.map((a) => (
                    <div key={a.id_aktivitas} className="py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200/60 text-[#0F5132] text-[10px] font-bold">
                            {a.jenis_aktivitas}
                          </span>
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {a.nama_pengguna || 'Sistem'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1 line-clamp-1">{a.keterangan || a.objek_diubah}</p>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">{formatDateTime(a.waktu)}</span>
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
          {/* 4 Modern KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => openDrilldown('Seluruh Penugasan', 'penugasan', data.drilldown?.penugasan)}
              className="bg-white rounded-2xl border border-slate-200/80 hover:border-emerald-300 hover:shadow-md p-5 text-left transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Total Penugasan</span>
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center">
                  <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M9 11l3 3L22 4" />
                    <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                  </svg>
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 mt-2.5 tabular-nums">
                {data.penugasanSummary.total}
              </div>
              <div className="mt-2 flex items-center justify-between text-xs">
                <span className="text-emerald-700 font-semibold">{data.penugasanSummary.selesai} selesai</span>
                <span className="text-slate-400">Progres {data.penugasanSummary.rataProgres}%</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                openDrilldown(
                  'Penugasan Aktif',
                  'penugasan',
                  (data.drilldown?.penugasan || []).filter((t) =>
                    ['Ditugaskan', 'Diterima', 'Dikerjakan'].includes(t.status),
                  ),
                )
              }
              className="bg-white rounded-2xl border border-slate-200/80 hover:border-amber-300 hover:shadow-md p-5 text-left transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Penugasan Aktif</span>
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 mt-2.5 tabular-nums">
                {data.penugasanSummary.aktif}
              </div>
              <div className="mt-2 text-xs text-amber-700 font-medium">
                {data.penugasanSummary.mendekatiTenggat} mendekati tenggat
              </div>
            </button>

            <button
              type="button"
              onClick={() => openDrilldown('Logbook Kegiatan', 'logbook', data.drilldown?.logbook)}
              className="bg-white rounded-2xl border border-slate-200/80 hover:border-emerald-300 hover:shadow-md p-5 text-left transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Logbook Tervalidasi</span>
                <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
                  <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 mt-2.5 tabular-nums">
                {data.logbookSummary.perStatus?.Tervalidasi || 0}
                <span className="text-sm font-semibold text-slate-400"> / {data.logbookSummary.total}</span>
              </div>
              <div className="mt-2 text-xs text-slate-500">
                {data.logbookSummary.perStatus?.Diajukan || 0} menunggu ·{' '}
                {data.logbookSummary.perStatus?.['Perlu Perbaikan'] || 0} revisi
              </div>
            </button>

            <button
              type="button"
              onClick={() => openDrilldown('Sesi Presensi', 'presensi', data.drilldown?.presensi)}
              className="bg-white rounded-2xl border border-slate-200/80 hover:border-sky-300 hover:shadow-md p-5 text-left transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Kehadiran Presensi</span>
                <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center">
                  <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="8.5" cy="7" r="4" />
                    <polyline points="17 11 19 13 23 9" />
                  </svg>
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 mt-2.5 tabular-nums">
                {data.presensiSummary.rataKehadiranEvent}%
              </div>
              <div className="mt-2 text-xs text-slate-500">
                {data.presensiSummary.sesiSelesai}/{data.presensiSummary.totalSesi} sesi lengkap
              </div>
            </button>
          </div>

          {/* Ringkasan Pekerjaan Khusus Tendik (#81) */}
          {data.roleKey === 'tendik' && data.tendikWorkSummary && (
            <div className="bg-white rounded-2xl border border-emerald-200/80 border-t-[3px] border-t-[#0F5132] p-5 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Ringkasan Pekerjaan &amp; Kegiatan Harian</h2>
                  <p className="text-[11.5px] text-slate-500 mt-0.5">
                    Rekapitulasi tugas yang diterima serta logbook kegiatan Anda.
                  </p>
                </div>
                {onNavigate && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate('penugasan-masuk')}
                      className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#0F5132] text-[11.5px] font-bold transition-colors cursor-pointer"
                    >
                      Lihat Penugasan →
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('logbook')}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11.5px] font-semibold transition-colors cursor-pointer"
                    >
                      Buka Logbook
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="rounded-xl bg-emerald-50/55 border border-emerald-100 p-3.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">Total Diterima</span>
                  <div className="text-2xl font-extrabold text-[#0F5132] mt-1 tabular-nums">
                    {data.tendikWorkSummary.totalDiterima}
                  </div>
                  <span className="text-[10.5px] text-slate-500">Rata progres {data.tendikWorkSummary.rataProgres}%</span>
                </div>
                <div className="rounded-xl bg-amber-50/55 border border-amber-100 p-3.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">Menunggu Respons</span>
                  <div className="text-2xl font-extrabold text-amber-700 mt-1 tabular-nums">
                    {data.tendikWorkSummary.menungguRespons}
                  </div>
                  <span className="text-[10.5px] text-slate-500">Perlu konfirmasi</span>
                </div>
                <div className="rounded-xl bg-sky-50/55 border border-sky-100 p-3.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">Sedang Dikerjakan</span>
                  <div className="text-2xl font-extrabold text-sky-700 mt-1 tabular-nums">
                    {data.tendikWorkSummary.sedangDikerjakan}
                  </div>
                  <span className="text-[10.5px] text-slate-500">Tugas berjalan</span>
                </div>
                <div className="rounded-xl bg-emerald-50/55 border border-emerald-100 p-3.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">Selesai</span>
                  <div className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
                    {data.tendikWorkSummary.selesai}
                  </div>
                  <span className="text-[10.5px] text-slate-500">Tuntas dikerjakan</span>
                </div>
                <div className="col-span-2 sm:col-span-1 rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                  <span className="text-[11px] font-semibold text-slate-500 block">Kegiatan Harian</span>
                  <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                    {data.tendikWorkSummary.kegiatanHarianTotal}
                  </div>
                  <span className="text-[10.5px] text-emerald-700 font-medium">
                    {data.tendikWorkSummary.kegiatanHarianValid} valid · {data.tendikWorkSummary.kegiatanBulanIni} bln ini
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Visual Analytics Row: Donut Distribution + Kepanitiaan (Dekan) / Status Logbook (Lainnya) & Monthly Trend */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Donut + Breakdown Penugasan */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-bold text-slate-900">Distribusi Status Penugasan</h2>
                <span className="text-xs font-semibold text-slate-400">{data.penugasanSummary.total} tugas</span>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-6 my-auto py-2">
                <DonutChart
                  centerValue={data.penugasanSummary.total}
                  centerLabel="Tugas"
                  segments={Object.entries(data.penugasanSummary.perStatus || {}).map(([st, count]) => ({
                    label: st,
                    value: count,
                    color: statusColorHex(st),
                  }))}
                />

                <div className="flex-1 w-full flex flex-col gap-2.5">
                  {Object.entries(data.penugasanSummary.perStatus || {}).map(([st, count]) => {
                    const maxCount = Math.max(1, data.penugasanSummary.total || 1);
                    const pct = Math.round((count / maxCount) * 100);
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          openDrilldown(
                            `Penugasan: ${st}`,
                            'penugasan',
                            (data.drilldown?.penugasan || []).filter((t) => t.status === st),
                          )
                        }
                        className="flex flex-col gap-1 text-left group cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 font-medium text-slate-600 group-hover:text-slate-900">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: statusColorHex(st) }}
                            />
                            {st}
                          </span>
                          <span className="font-bold text-slate-900">{count}</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${pct}%`, backgroundColor: statusColorHex(st) }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Dekan: Visualisasi Kepanitiaan (#39, #40) | Role Lain: Status Logbook + Tren Bulanan */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs flex flex-col justify-between gap-6">
              {data.roleKey === 'dekan' ? (
                <div>
                  <div className="flex items-center justify-between mb-3.5">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">Visualisasi Kepanitiaan</h2>
                      <span className="text-[11px] text-slate-400">
                        Progres kepanitiaan aktif, distribusi anggota, &amp; penyelesaian tugas
                      </span>
                    </div>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('kepanitiaan')}
                        className="text-xs font-bold text-[#0F5132] hover:underline cursor-pointer shrink-0"
                      >
                        Lihat Semua →
                      </button>
                    )}
                  </div>

                  {/* Ringkasan Kepanitiaan */}
                  <div className="grid grid-cols-3 gap-3 mb-4">
                    <button
                      type="button"
                      onClick={() => openDrilldown('Daftar Kepanitiaan', 'kepanitiaan', data.drilldown?.kepanitiaan)}
                      className="p-3 rounded-xl border border-emerald-200/70 bg-emerald-50/45 hover:bg-emerald-50 text-left transition-all cursor-pointer"
                    >
                      <span className="text-[11px] font-semibold text-slate-500 block">Kepanitiaan Aktif</span>
                      <div className="text-2xl font-extrabold text-[#0F5132] mt-0.5 tabular-nums">
                        {data.kepanitiaanSummary?.aktif ?? 0}
                        <span className="text-xs font-semibold text-slate-400"> / {data.kepanitiaanSummary?.total ?? 0}</span>
                      </div>
                      <span className="text-[10.5px] text-slate-500">{data.kepanitiaanSummary?.selesai ?? 0} selesai</span>
                    </button>

                    <div className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/60">
                      <span className="text-[11px] font-semibold text-slate-500 block">Rasio Tugas Selesai</span>
                      <div className="text-2xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
                        {data.kepanitiaanSummary?.rasioSelesai ?? 0}%
                      </div>
                      <span className="text-[10.5px] text-emerald-700 font-medium">
                        {data.kepanitiaanSummary?.tugasSelesai ?? 0}/{data.kepanitiaanSummary?.tugasTotal ?? 0} tugas
                      </span>
                    </div>

                    <div className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/60">
                      <span className="text-[11px] font-semibold text-slate-500 block">Distribusi Anggota</span>
                      <div className="text-sm font-extrabold text-slate-900 mt-1.5 tabular-nums">
                        {data.kepanitiaanSummary?.anggotaDosen ?? 0} Dosen · {data.kepanitiaanSummary?.anggotaTendik ?? 0} Tendik
                      </div>
                      {(() => {
                        const d = data.kepanitiaanSummary?.anggotaDosen ?? 0;
                        const t = data.kepanitiaanSummary?.anggotaTendik ?? 0;
                        const sum = Math.max(1, d + t);
                        const pctDosen = Math.round((d / sum) * 100);
                        return (
                          <div className="w-full h-1.5 bg-teal-200 rounded-full overflow-hidden mt-2 flex">
                            <div className="h-full bg-[#0F5132]" style={{ width: `${pctDosen}%` }} title={`Dosen: ${d}`} />
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Progres Daftar Kepanitiaan */}
                  {data.kepanitiaanSummary?.daftarKepanitiaan?.length > 0 ? (
                    <div className="flex flex-col gap-2.5">
                      {data.kepanitiaanSummary.daftarKepanitiaan.map((k) => (
                        <div key={k.id_kepanitiaan} className="flex flex-col gap-1">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <span className="font-semibold text-slate-800 truncate">{k.nama_kegiatan}</span>
                            <span className="text-[11px] font-bold text-[#0F5132] shrink-0 tabular-nums">
                              {k.progres}% <span className="font-normal text-slate-400">({k.tugas_selesai}/{k.tugas_total} tugas · {k.jumlah_anggota} org)</span>
                            </span>
                          </div>
                          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-[#0F5132] to-emerald-500 rounded-full transition-all"
                              style={{ width: `${Math.max(k.progres > 0 ? 6 : 0, k.progres)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 py-4 text-center">Belum ada kepanitiaan terdaftar.</p>
                  )}
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-3.5">
                    <h2 className="text-sm font-bold text-slate-900">Status Logbook</h2>
                    <span className="text-xs font-semibold text-slate-400">{data.logbookSummary.total} entri</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {Object.entries(data.logbookSummary.perStatus || {}).map(([st, count]) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          openDrilldown(
                            `Logbook: ${st}`,
                            'logbook',
                            (data.drilldown?.logbook || []).filter((lb) => lb.statusLabel === st),
                          )
                        }
                        className="p-3.5 rounded-xl border border-slate-200/80 hover:border-[#0F5132] bg-slate-50/60 hover:bg-emerald-50/40 text-left transition-all cursor-pointer"
                      >
                        <span className="text-[11px] font-semibold text-slate-500 block truncate">{st}</span>
                        <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{count}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {data.trenBulanan && data.trenBulanan.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Tren Bulanan
                    </h3>
                    <div className="flex items-center gap-4 text-[11px] font-semibold text-slate-500">
                      <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-[#0F5132]" /> Penugasan
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400" /> Logbook
                      </span>
                    </div>
                  </div>
                  <div className="relative grid grid-cols-6 gap-3 items-end h-32 pt-4 px-2 border-b border-slate-100 bg-[linear-gradient(to_bottom,#f1f5f9_1px,transparent_1px)] bg-[length:100%_32px]">
                    {data.trenBulanan.map((item) => {
                      const maxVal = Math.max(
                        1,
                        ...data.trenBulanan.map((x) => Math.max(x.penugasan, x.logbook)),
                      );
                      const hTask = Math.max(8, Math.round((item.penugasan / maxVal) * 100));
                      const hLb = Math.max(8, Math.round((item.logbook / maxVal) * 100));
                      return (
                        <div key={item.bulan} className="flex flex-col items-center gap-1.5 h-full justify-end">
                          <div className="flex items-end gap-1.5 h-24">
                            <div
                              title={`Penugasan: ${item.penugasan}`}
                              className="w-3.5 bg-gradient-to-t from-[#0F5132] to-emerald-700 rounded-t-md transition-all"
                              style={{ height: `${hTask}%` }}
                            />
                            <div
                              title={`Logbook: ${item.logbook}`}
                              className="w-3.5 bg-gradient-to-t from-emerald-400 to-teal-300 rounded-t-md transition-all"
                              style={{ height: `${hLb}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-semibold text-slate-500 pb-1">
                            {(() => {
                              const m = String(item.bulan || '').match(/^(\d{4})-(\d{2})$/);
                              if (!m) return item.bulan;
                              const namaBulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
                              return `${namaBulan[Number(m[2]) - 1] || m[2]} ${m[1].slice(2)}`;
                            })()}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Tabel Ringkas Kinerja Pegawai (untuk pimpinan) */}
          {['dekan', 'kepalaKantor', 'kasi'].includes(data.roleKey) && data.distribusiPegawai?.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  Kinerja &amp; Beban Kerja Pegawai ({data.distribusiPegawai.length})
                </h2>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('rekap')}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-50 text-[#0F5132] hover:bg-emerald-100 text-xs font-bold transition-colors cursor-pointer"
                  >
                    Rekap Lengkap →
                  </button>
                )}
              </div>
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel ringkasan kinerja pegawai">
                <table className="w-full text-sm max-sm:min-w-[600px]">
                  <thead className="bg-emerald-50/85 text-left text-[11px] font-bold text-[#0F5132] uppercase tracking-wider border-b border-emerald-200/80">
                    <tr>
                      <th className="px-6 py-3.5">Pegawai</th>
                      <th className="px-4 py-3.5">Jabatan &amp; Unit</th>
                      <th className="px-4 py-3.5 text-center">Tugas Aktif</th>
                      <th className="px-4 py-3.5">Progres</th>
                      <th className="px-4 py-3.5 text-center">Logbook Valid</th>
                      <th className="px-6 py-3.5 text-right">Beban Kerja</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {data.distribusiPegawai.map((emp) => (
                      <tr key={emp.id_pengguna} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-6 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-emerald-50 text-[#0F5132] font-bold text-[11px] flex items-center justify-center shrink-0">
                              {getInitials(emp.nama)}
                            </div>
                            <span className="font-bold text-slate-900 text-[13px]">{emp.nama}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-slate-600">
                          <div className="font-medium text-slate-800">{emp.jabatan}</div>
                          <div className="text-[11px] text-slate-400">{emp.unit}</div>
                        </td>
                        <td className="px-4 py-3.5 text-center font-bold text-slate-800">{emp.tugas_aktif}</td>
                        <td className="px-4 py-3.5 w-40">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#0F5132] rounded-full"
                                style={{ width: `${emp.rata_progres || 0}%` }}
                              />
                            </div>
                            <span className="font-bold text-[#0F5132] w-9 text-right">{emp.rata_progres}%</span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-center font-semibold text-slate-700">
                          {emp.logbook_tervalidasi} / {emp.total_logbook}
                        </td>
                        <td className="px-6 py-3.5 text-right">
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
        <div className="work-modal fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[85dvh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {drilldownModal.title} ({drilldownModal.items.length})
              </h3>
              <button
                type="button"
                onClick={() => setDrilldownModal(null)}
                className="w-8 h-8 rounded-xl hover:bg-slate-100 text-slate-500 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-3 sm:p-6 overflow-auto flex-1">
              {drilldownModal.items.length === 0 ? (
                <p className="text-center text-xs text-slate-400 py-8">Belum ada data pada kategori ini.</p>
              ) : drilldownModal.type === 'penugasan' ? (
                <div className="flex flex-col gap-2.5">
                  {drilldownModal.items.map((t) => (
                    <div key={t.id_penugasan} className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/50">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[#0F5132]">
                          #PN-{String(t.id_penugasan).padStart(3, '0')} · {t.nama_penerima} ({t.unit_penerima})
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {t.status} ({t.persen_progres || 0}%)
                        </span>
                      </div>
                      <p className="text-sm text-slate-900 font-semibold mt-1">{t.deskripsi}</p>
                      <p className="text-xs text-slate-500 mt-1">
                        Prioritas {t.prioritas} · Tenggat {formatDate(t.tenggat)} · Pemberi: {t.nama_pemberi}
                      </p>
                    </div>
                  ))}
                </div>
              ) : drilldownModal.type === 'logbook' ? (
                <div className="flex flex-col gap-2.5">
                  {drilldownModal.items.map((lb) => (
                    <div key={lb.id_logbook} className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/50">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[#0F5132]">
                          {formatDate(lb.tgl_kegiatan)} · {lb.nama_pegawai}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-800 border border-sky-200">
                          {lb.statusLabel || lb.status}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900 mt-1">{lb.judul || lb.kategori}</p>
                      <p className="text-xs text-slate-600 mt-0.5">{lb.uraian}</p>
                    </div>
                  ))}
                </div>
              ) : drilldownModal.type === 'presensi' ? (
                <table className="w-full min-w-[520px] text-xs">
                  <thead className="bg-emerald-50/85 text-left font-bold text-[#0F5132] uppercase border-b border-emerald-200/80">
                    <tr>
                      <th className="p-2.5">Tanggal</th>
                      <th className="p-2.5">Pegawai</th>
                      <th className="p-2.5">Unit</th>
                      <th className="p-2.5">Mode</th>
                      <th className="p-2.5">Status</th>
                      <th className="p-2.5">Event</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {drilldownModal.items.map((pr) => (
                      <tr key={pr.id_presensi}>
                        <td className="p-2.5">{formatDate(pr.tgl_sesi)}</td>
                        <td className="p-2.5 font-semibold text-slate-900">{pr.nama_pegawai}</td>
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
                <table className="w-full min-w-[480px] text-xs">
                  <thead className="bg-emerald-50/85 text-left font-bold text-[#0F5132] uppercase border-b border-emerald-200/80">
                    <tr>
                      <th className="p-2.5">Nama</th>
                      <th className="p-2.5">Username</th>
                      <th className="p-2.5">Role</th>
                      <th className="p-2.5">Jabatan</th>
                      <th className="p-2.5">Unit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {drilldownModal.items.map((a) => (
                      <tr key={a.id_pengguna}>
                        <td className="p-2.5 font-semibold text-slate-900">{a.nama}</td>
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
                    <div key={k.id_kepanitiaan} className="p-3.5 rounded-xl border border-slate-200">
                      <div className="flex justify-between">
                        <span className="font-bold text-sm text-slate-900">{k.nama_kegiatan}</span>
                        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-[#0F5132]">
                          {k.status_kepanitiaan}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        {formatDate(k.periode_mulai)} – {formatDate(k.periode_selesai)} · {k.jumlah_anggota} anggota
                      </p>
                    </div>
                  ))}
                </div>
              ) : drilldownModal.type === 'penugasanKepanitiaan' ? (
                <div className="flex flex-col gap-2.5">
                  {drilldownModal.items.map((item) => (
                    <div key={item.id_anggota} className="p-3.5 rounded-xl border border-slate-200">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-bold text-sm text-slate-900">{item.nama_kegiatan}</span>
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                            item.status_respons === 'diterima'
                              ? 'bg-emerald-50 text-[#0F5132] border-emerald-200'
                              : item.status_respons === 'ditolak'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          {item.status_respons}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">
                        <strong>{item.nama_anggota}</strong> · Peran: {item.peran} · Periode{' '}
                        {formatDate(item.periode_mulai)} – {formatDate(item.periode_selesai)}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {drilldownModal.items.map((a) => (
                    <div key={a.id_aktivitas} className="p-3.5 rounded-xl border border-slate-200">
                      <div className="flex justify-between">
                        <span className="font-bold text-xs text-[#0F5132]">{a.jenis_aktivitas}</span>
                        <span className="text-xs text-slate-400">{formatDateTime(a.waktu)}</span>
                      </div>
                      <p className="text-xs text-slate-900 mt-1">{a.keterangan || a.objek_diubah}</p>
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

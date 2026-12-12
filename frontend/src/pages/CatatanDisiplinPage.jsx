import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  fetchCatatanDisiplin,
  fetchCatatanDisiplinSummary,
} from '../services/catatanDisiplinApi';
import { getRoleDefinition } from '../components/roleConfig';

const BULAN_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatTanggalId(val) {
  if (!val) return '-';
  const s = String(val).slice(0, 10);
  const parts = s.split('-');
  if (parts.length !== 3) return s;
  const [y, m, d] = parts;
  return `${d} ${BULAN_ID[Number(m) - 1] || m} ${y}`;
}

function KategoriBadge({ kategori, label }) {
  const styles = {
    tugas_lewat_tenggat: 'bg-red-100 text-red-800 border-red-200',
    tugas_selesai_terlambat: 'bg-orange-100 text-orange-800 border-orange-200',
    presensi_terlambat: 'bg-amber-100 text-amber-800 border-amber-200',
    pelanggaran_logbook_fatal: 'bg-rose-900 text-white border-rose-950',
  };
  return (
    <span
      className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-bold whitespace-nowrap ${
        styles[kategori] || 'bg-slate-100 text-slate-800 border-slate-200'
      }`}
    >
      {label}
    </span>
  );
}

export default function CatatanDisiplinPage({ user }) {
  const [records, setRecords] = useState([]);
  const [availableRoles, setAvailableRoles] = useState([]);
  const [summary, setSummary] = useState({
    total_catatan: 0,
    tugas_lewat_tenggat: 0,
    tugas_selesai_terlambat: 0,
    presensi_terlambat: 0,
    pelanggaran_logbook_fatal: 0,
    pegawai_terdampak: 0,
  });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Filter states
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('Semua');
  const [roleFilter, setRoleFilter] = useState('Semua');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // View-only detail modal
  const [detailItem, setDetailItem] = useState(null);

  const userDef = useMemo(() => getRoleDefinition(user), [user]);
  const isDekan = userDef?.code === 'LEVEL_1_DEKAN';

  const loadData = useCallback(async () => {
    const uid = user?.id;
    if (!uid) return;
    setLoading(true);
    setErrorMsg('');
    const filters = {
      search: search.trim(),
      type: typeFilter,
      role: roleFilter,
      start_date: startDate,
      end_date: endDate,
    };
    try {
      const [listRes, summaryRes] = await Promise.all([
        fetchCatatanDisiplin(uid, filters),
        fetchCatatanDisiplinSummary(uid, filters),
      ]);
      setRecords(listRes.data || []);
      if (Array.isArray(listRes.available_roles)) {
        setAvailableRoles(listRes.available_roles);
      }
      setSummary({
        total_catatan: Number(summaryRes.total_catatan || 0),
        tugas_lewat_tenggat: Number(summaryRes.tugas_lewat_tenggat || 0),
        tugas_selesai_terlambat: Number(summaryRes.tugas_selesai_terlambat || 0),
        presensi_terlambat: Number(summaryRes.presensi_terlambat || 0),
        pelanggaran_logbook_fatal: Number(summaryRes.pelanggaran_logbook_fatal || summaryRes.total_pelanggaran_logbook_fatal || 0),
        pegawai_terdampak: Number(summaryRes.pegawai_terdampak || 0),
      });
    } catch (err) {
      setErrorMsg(err.message || 'Gagal memuat data catatan disiplin.');
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [user?.id, search, typeFilter, roleFilter, startDate, endDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleResetFilters = () => {
    setSearch('');
    setTypeFilter('Semua');
    setRoleFilter('Semua');
    setStartDate('');
    setEndDate('');
  };

  const hasActiveFilter =
    Boolean(search.trim()) ||
    typeFilter !== 'Semua' ||
    roleFilter !== 'Semua' ||
    Boolean(startDate) ||
    Boolean(endDate);

  return (
    <main data-work-page className="flex-1 p-6 md:p-8 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      {/* Header Read-Only */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
              Catatan Disiplin Pegawai
            </h1>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700">
              👁 Mode Baca-Saja (Read-Only)
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isDekan
              ? 'Pemantauan otomatis keterlambatan tugas dan presensi seluruh pegawai FTI Universitas Andalas.'
              : 'Pemantauan otomatis keterlambatan tugas dan presensi pegawai di bawah garis koordinasi Wakil Dekan.'}
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
          ⚠️ {errorMsg}
        </div>
      )}

      {/* 5 Kartu Ringkasan KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500">Total Catatan Disiplin</span>
          <div className="text-3xl font-extrabold text-slate-900 mt-2 tabular-nums">
            {summary.total_catatan}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 font-medium">
            {summary.pegawai_terdampak} pegawai terdampak
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-red-200/70 shadow-2xs">
          <span className="text-xs font-semibold text-red-700">Tugas Lewat Tenggat</span>
          <div className="text-3xl font-extrabold text-red-700 mt-2 tabular-nums">
            {summary.tugas_lewat_tenggat}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 font-medium">Belum selesai &amp; lewat deadline</div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-orange-200/70 shadow-2xs">
          <span className="text-xs font-semibold text-orange-700">Tugas Selesai Terlambat</span>
          <div className="text-3xl font-extrabold text-orange-600 mt-2 tabular-nums">
            {summary.tugas_selesai_terlambat}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 font-medium">Selesai melewati tenggat</div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-amber-200/70 shadow-2xs">
          <span className="text-xs font-semibold text-amber-700">Terlambat Presensi</span>
          <div className="text-3xl font-extrabold text-amber-600 mt-2 tabular-nums">
            {summary.presensi_terlambat}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 font-medium">Masuk melebihi jam kerja</div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-rose-300 shadow-2xs">
          <span className="text-xs font-semibold text-rose-900">Pelanggaran Logbook Fatal</span>
          <div className="text-3xl font-extrabold text-rose-900 mt-2 tabular-nums">
            {summary.pelanggaran_logbook_fatal}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 font-medium">Penolakan fatal oleh atasan</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs flex flex-col gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama pegawai atau judul tugas..."
            className="h-10 px-3.5 rounded-xl bg-slate-50/70 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F5132]"
          />

          <select
            aria-label="Filter Kategori"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-10 px-3 rounded-xl bg-slate-50/70 border border-slate-200 text-xs font-semibold text-slate-700 focus:outline-none focus:bg-white focus:border-[#0F5132] cursor-pointer"
          >
            <option value="Semua">Semua Kategori</option>
            <option value="tugas_lewat_tenggat">Tugas Lewat Tenggat</option>
            <option value="tugas_selesai_terlambat">Tugas Selesai Terlambat</option>
            <option value="presensi_terlambat">Terlambat Presensi</option>
            <option value="pelanggaran_logbook_fatal">Pelanggaran Logbook Fatal</option>
          </select>

          <select
            aria-label="Filter Jabatan"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="h-10 px-3 rounded-xl bg-slate-50/70 border border-slate-200 text-xs font-semibold text-slate-700 focus:outline-none focus:bg-white focus:border-[#0F5132] cursor-pointer"
          >
            <option value="Semua">Semua Jabatan / Role</option>
            {availableRoles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Tanggal Mulai"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            title="Tanggal Mulai"
            className="h-10 px-3 rounded-xl bg-slate-50/70 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-[#0F5132]"
          />

          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label="Tanggal Selesai"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              title="Tanggal Akhir"
              className="flex-1 h-10 px-3 rounded-xl bg-slate-50/70 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-[#0F5132]"
            />
            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tabel Catatan Disiplin (Read-Only) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Daftar catatan disiplin pegawai">
          <table className="w-full text-left border-collapse max-sm:min-w-[600px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3.5 px-5">Tanggal / Tenggat</th>
                <th className="py-3.5 px-4">Nama Pegawai &amp; Jabatan</th>
                <th className="py-3.5 px-4">Kategori</th>
                <th className="py-3.5 px-4">Keterangan</th>
                <th className="py-3.5 px-4">Durasi Keterlambatan</th>
                <th className="py-3.5 px-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Memuat data catatan disiplin...
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500 font-medium">
                    {hasActiveFilter
                      ? 'Tidak ada catatan disiplin yang sesuai dengan filter.'
                      : 'Tidak ada catatan keterlambatan tugas maupun presensi saat ini.'}
                  </td>
                </tr>
              ) : (
                records.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors align-top">
                    <td className="py-4 px-5 whitespace-nowrap">
                      <div className="font-bold text-slate-800">{formatTanggalId(item.tanggal)}</div>
                      {item.kategori === 'tugas_selesai_terlambat' && item.tenggat && (
                        <div className="text-[10.5px] text-slate-400 mt-0.5">
                          Tenggat: {formatTanggalId(item.tenggat)}
                        </div>
                      )}
                    </td>

                    <td className="py-4 px-4">
                      <div className="font-bold text-slate-900">{item.nama_pegawai}</div>
                      <div className="text-[11px] text-slate-500">
                        {item.nama_jabatan} · {item.nama_unit}
                      </div>
                    </td>

                    <td className="py-4 px-4 whitespace-nowrap">
                      <KategoriBadge kategori={item.kategori} label={item.kategori_label} />
                    </td>

                    <td className="py-4 px-4 max-w-md">
                      <div className="font-medium text-slate-800 leading-relaxed">{item.keterangan}</div>
                    </td>

                    <td className="py-4 px-4 whitespace-nowrap">
                      <span className="inline-flex px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-extrabold">
                        {item.durasi_label}
                      </span>
                    </td>

                    <td className="py-4 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setDetailItem(item)}
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[#0F5132] hover:bg-emerald-100 text-[11px] font-bold cursor-pointer"
                      >
                        Lihat Detail
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Lihat Detail (View-Only) */}
      {detailItem && (
        <div
          className="work-modal fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 overflow-y-auto"
          onClick={() => setDetailItem(null)}
        >
          <div
            className="bg-white w-full max-w-xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Detail Catatan Disiplin
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Mode Baca-Saja (Data otomatis dari sistem)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 flex flex-col gap-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <KategoriBadge kategori={detailItem.kategori} label={detailItem.kategori_label} />
                <span className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-extrabold">
                  {detailItem.durasi_label}
                </span>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Pegawai</span>
                  <div className="font-bold text-slate-900 mt-0.5">{detailItem.nama_pegawai}</div>
                  <div className="text-[11px] text-slate-500">{detailItem.nama_jabatan}</div>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Unit Kerja</span>
                  <div className="font-bold text-slate-900 mt-0.5">{detailItem.nama_unit || '-'}</div>
                  <div className="text-[11px] text-slate-500">{detailItem.nama_role}</div>
                </div>
              </div>

              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase">Keterangan</span>
                <p className="font-semibold text-slate-900 mt-1 leading-relaxed">
                  {detailItem.keterangan}
                </p>
              </div>

              {detailItem.source_type === 'penugasan' && detailItem.detail && (
                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Pemberi Tugas</span>
                    <div className="font-bold text-slate-800 mt-0.5">{detailItem.detail.nama_pemberi}</div>
                    <div className="text-[11px] text-slate-500">{detailItem.detail.jabatan_pemberi}</div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Status &amp; Progres</span>
                    <div className="font-bold text-slate-800 mt-0.5">
                      {detailItem.detail.status_tugas} ({detailItem.detail.persen_progres}%)
                    </div>
                    <div className="text-[11px] text-slate-500">Prioritas: {detailItem.detail.prioritas}</div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Tenggat Waktu</span>
                    <div className="font-bold text-slate-800 mt-0.5">
                      {formatTanggalId(detailItem.detail.tenggat)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Tanggal Selesai</span>
                    <div className="font-bold text-slate-800 mt-0.5">
                      {detailItem.detail.tgl_selesai ? formatTanggalId(detailItem.detail.tgl_selesai) : 'Belum selesai'}
                    </div>
                  </div>
                  {detailItem.detail.catatan_progres && (
                    <div className="col-span-2 p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Catatan Progres Terakhir</span>
                      <p className="text-slate-700 mt-1">{detailItem.detail.catatan_progres}</p>
                    </div>
                  )}
                </div>
              )}

              {detailItem.source_type === 'presensi' && detailItem.detail && (
                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Tanggal Sesi</span>
                    <div className="font-bold text-slate-800 mt-0.5">
                      {formatTanggalId(detailItem.detail.tgl_sesi)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Shift &amp; Mode</span>
                    <div className="font-bold text-slate-800 mt-0.5">
                      {detailItem.detail.shift} ({detailItem.detail.mode_kerja})
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Jam Masuk</span>
                    <div className="font-bold text-rose-700 mt-0.5">{detailItem.detail.jam_mulai} WIB</div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Jam Pulang</span>
                    <div className="font-bold text-slate-800 mt-0.5">{detailItem.detail.jam_akhir} WIB</div>
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-100 flex justify-end bg-slate-50/60">
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="px-4 py-2 rounded-lg bg-[#0F5132] text-white text-xs font-bold hover:bg-[#14532D] cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

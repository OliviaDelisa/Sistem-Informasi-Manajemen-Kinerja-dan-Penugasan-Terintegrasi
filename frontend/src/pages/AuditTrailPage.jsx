import React, { useState, useEffect, useCallback } from 'react';
import { fetchAuditTrail } from '../services/kinerjaApi';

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
    second: '2-digit',
  });
}

function snapshotFields(value) {
  if (value === null || value === undefined) return {};
  return typeof value === 'object' && !Array.isArray(value) ? value : { Nilai: value };
}

function formatAuditValue(value) {
  if (value === undefined) return 'Tidak ada';
  if (value === null) return 'Kosong';
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak';
  if (Array.isArray(value)) return value.length ? value.map(formatAuditValue).join(', ') : 'Daftar kosong';
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([field, item]) => `${field.replaceAll('_', ' ')}: ${formatAuditValue(item)}`)
      .join('\n') || 'Kosong';
  }
  return String(value);
}

export default function AuditTrailPage({ user }) {
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 30, total: 0, totalPages: 1 });
  const [filterOptions, setFilterOptions] = useState({ jenisAktivitas: [], pengguna: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [idPengguna, setIdPengguna] = useState('semua');
  const [jenisAktivitas, setJenisAktivitas] = useState('semua');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  // Detail modal
  const [selectedDetail, setSelectedDetail] = useState(null);

  const loadAudit = useCallback(async () => {
    if (!user?.id) return;
    if (startDate && endDate && endDate < startDate) {
      setError('Tanggal akhir tidak boleh lebih awal dari tanggal awal.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await fetchAuditTrail(user.id, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        id_pengguna: idPengguna !== 'semua' ? idPengguna : undefined,
        jenis_aktivitas: jenisAktivitas !== 'semua' ? jenisAktivitas : undefined,
        search: search.trim() || undefined,
        page,
        limit: 30,
      });
      setRows(res.data || []);
      setPagination(res.pagination || { page: 1, limit: 30, total: 0, totalPages: 1 });
      setFilterOptions(res.filterOptions || { jenisAktivitas: [], pengguna: [] });
    } catch (err) {
      setError(err.message || 'Gagal memuat catatan Audit Trail.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, startDate, endDate, idPengguna, jenisAktivitas, search, page]);

  useEffect(() => {
    loadAudit();
  }, [loadAudit]);

  const handleResetFilters = () => {
    setStartDate('');
    setEndDate('');
    setIdPengguna('semua');
    setJenisAktivitas('semua');
    setSearch('');
    setPage(1);
  };

  const before = snapshotFields(selectedDetail?.data_sebelum);
  const after = snapshotFields(selectedDetail?.data_sesudah);
  const comparisonFields = [...new Set([...Object.keys(before), ...Object.keys(after)])];

  return (
    <div className="admin-page-spacing p-4 md:p-6 max-w-7xl mx-auto w-full flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">Audit Trail</h1>
          <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/70 text-[#0F5132] text-[11px] font-bold">
            {pagination.total} entri
          </span>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-bold text-gray-500 uppercase">Tanggal Awal</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-bold text-gray-500 uppercase">Tanggal Akhir</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-bold text-gray-500 uppercase">Pengguna</label>
          <select
            value={idPengguna}
            onChange={(e) => {
              setIdPengguna(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white"
          >
            <option value="semua">Semua Pengguna</option>
            {filterOptions.pengguna.map((u) => (
              <option key={u.id_pengguna} value={u.id_pengguna}>
                {u.nama} ({u.nama_role})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-bold text-gray-500 uppercase">Jenis Aktivitas</label>
          <select
            value={jenisAktivitas}
            onChange={(e) => {
              setJenisAktivitas(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white"
          >
            <option value="semua">Semua Aktivitas</option>
            {filterOptions.jenisAktivitas.map((j) => (
              <option key={j} value={j}>
                {j}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-bold text-gray-500 uppercase">Pencarian Cepat</label>
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari objek / keterangan..."
            className="px-3 py-2 rounded-xl border border-gray-300 text-sm"
          />
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={loadAudit}
            className="flex-1 px-3 py-2 rounded-xl bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold cursor-pointer"
          >
            Filter
          </button>
          <button
            type="button"
            onClick={handleResetFilters}
            className="px-3 py-2 rounded-xl border border-gray-300 text-gray-700 text-xs font-bold cursor-pointer"
          >
            Reset
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm font-medium flex justify-between items-center">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadAudit}
            className="px-3 py-1 rounded-lg bg-red-700 text-white text-xs font-semibold cursor-pointer"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-gray-500">Memuat jurnal Audit Trail...</div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400">
            Belum ada catatan audit pada filter ini.
          </div>
        ) : (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabel Audit Trail">
            <table className="w-full min-w-[620px] text-sm">
              <thead className="bg-emerald-50/85 text-left text-[11px] font-bold text-[#0F5132] uppercase tracking-wider border-b border-emerald-200/80">
                <tr>
                  <th className="px-4 py-3.5">Waktu</th>
                  <th className="px-4 py-3.5">Pengguna</th>
                  <th className="px-4 py-3.5">Jenis Aktivitas</th>
                  <th className="px-4 py-3.5">Keterangan</th>
                  <th className="px-4 py-3.5 text-center">Perubahan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((item) => (
                  <tr key={item.id_aktivitas} className="hover:bg-gray-50/70">
                    <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">
                      {formatDateTime(item.waktu)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-xs text-[#0B1C30]">{item.nama_pengguna || 'Sistem'}</div>
                      <div className="text-[11px] text-gray-400">{item.nama_role || '-'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#DCFCE7] text-[#0F5132]">
                        {item.jenis_aktivitas}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600 max-w-sm">
                      <p className="break-words">{item.keterangan || '-'}</p>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => setSelectedDetail(item)}
                        className="px-3 py-1.5 rounded-lg border border-[#0F5132] text-[#0F5132] hover:bg-[#0F5132] hover:text-white text-xs font-bold cursor-pointer"
                      >
                        Lihat Detail
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {pagination.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
            <span>
              Halaman <strong>{pagination.page}</strong> dari <strong>{pagination.totalPages}</strong> (
              {pagination.total} entri)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg border border-gray-300 disabled:opacity-40 font-semibold cursor-pointer"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg border border-gray-300 disabled:opacity-40 font-semibold cursor-pointer"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </div>

      {selectedDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-2 sm:p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="audit-detail-title" className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-4xl max-h-[calc(100dvh-1rem)] sm:max-h-[88dvh] flex flex-col overflow-hidden">
            <div className="px-3 sm:px-6 py-3 sm:py-4 border-b border-gray-100 flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#0F5132]">
                  AUDIT #{selectedDetail.id_aktivitas}
                </span>
                <h3 id="audit-detail-title" className="text-base font-bold text-slate-900">{selectedDetail.jenis_aktivitas}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                aria-label="Tutup detail aktivitas"
                className="size-11 sm:size-8 shrink-0 rounded-lg hover:bg-gray-100 text-gray-500 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-3 sm:p-6 overflow-y-auto flex-1 flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs bg-gray-50 p-4 rounded-xl border border-gray-200 wrap-anywhere">
                <div>
                  <span className="text-gray-400 block font-semibold">Waktu</span>
                  <strong className="text-[#0B1C30]">{formatDateTime(selectedDetail.waktu)}</strong>
                </div>
                <div>
                  <span className="text-gray-400 block font-semibold">Pengguna</span>
                  <strong className="text-[#0B1C30]">{selectedDetail.nama_pengguna || 'Sistem'}</strong>
                  <span className="block text-gray-500">{selectedDetail.nama_role || '-'}</span>
                </div>
                <div>
                  <span className="text-gray-400 block font-semibold">Objek Diubah</span>
                  <strong className="text-[#0B1C30] font-mono">
                    {selectedDetail.objek_diubah || '-'}
                    {selectedDetail.id_objek ? ` #${selectedDetail.id_objek}` : ''}
                  </strong>
                </div>
                <div>
                  <span className="text-gray-400 block font-semibold">Keterangan</span>
                  <span className="text-[#0B1C30]">{selectedDetail.keterangan || '-'}</span>
                </div>
              </div>

              <section aria-labelledby="audit-comparison-title">
                <h4 id="audit-comparison-title" className="mb-2 text-sm font-bold text-[#0B1C30]">Perbandingan data</h4>
                {comparisonFields.length ? (
                  <div className="overflow-x-auto rounded-xl border border-gray-200" tabIndex={0} role="region" aria-labelledby="audit-comparison-title">
                    <table className="w-full min-w-[400px] table-fixed text-xs">
                      <thead className="bg-emerald-50/85 text-left text-[#0F5132] border-b border-emerald-200/80">
                        <tr>
                          <th scope="col" className="w-1/4 px-3 py-2">Data</th>
                          <th scope="col" className="px-3 py-2">Sebelum</th>
                          <th scope="col" className="px-3 py-2">Sesudah</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {comparisonFields.map((field) => {
                          const beforeValue = Object.hasOwn(before, field) ? before[field] : undefined;
                          const afterValue = Object.hasOwn(after, field) ? after[field] : undefined;
                          const changed = JSON.stringify(beforeValue) !== JSON.stringify(afterValue);
                          return (
                            <tr key={field} className={changed ? 'bg-amber-50' : ''}>
                              <th scope="row" className="px-3 py-2 text-left align-top font-semibold break-words text-[#0B1C30] first-letter:uppercase">
                                {field.replaceAll('_', ' ')}
                              </th>
                              <td className={`px-3 py-2 align-top whitespace-pre-wrap break-words ${changed ? 'text-rose-800' : 'text-slate-600'}`}>
                                {formatAuditValue(beforeValue)}
                              </td>
                              <td className={`px-3 py-2 align-top whitespace-pre-wrap break-words ${changed ? 'font-semibold text-emerald-800' : 'text-slate-600'}`}>
                                {formatAuditValue(afterValue)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="rounded-xl border border-gray-200 px-3 py-2 text-xs text-slate-600">
                    Aktivitas ini tidak menyimpan data sebelum atau sesudah.
                  </p>
                )}
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

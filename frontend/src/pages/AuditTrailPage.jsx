import React, { useState, useEffect, useCallback } from 'react';
import { fetchAuditTrail, fetchAuditDetail } from '../services/kinerjaApi';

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

function collectDiffKeys(beforeObj, afterObj) {
  const keys = new Set();
  if (beforeObj && typeof beforeObj === 'object' && !Array.isArray(beforeObj)) {
    Object.keys(beforeObj).forEach((k) => keys.add(k));
  }
  if (afterObj && typeof afterObj === 'object' && !Array.isArray(afterObj)) {
    Object.keys(afterObj).forEach((k) => keys.add(k));
  }
  return Array.from(keys);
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
  const [detailLoading, setDetailLoading] = useState(false);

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

  const handleOpenDetail = async (item) => {
    setDetailLoading(true);
    setSelectedDetail(item);
    try {
      const res = await fetchAuditDetail(user.id, item.id_aktivitas);
      if (res?.data) setSelectedDetail(res.data);
    } catch {
      // Gunakan data ringkas yang sudah tersedia jika request detail gagal
    } finally {
      setDetailLoading(false);
    }
  };

  const handleResetFilters = () => {
    setStartDate('');
    setEndDate('');
    setIdPengguna('semua');
    setJenisAktivitas('semua');
    setSearch('');
    setPage(1);
  };

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto w-full flex flex-col gap-5">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-bold tracking-wider uppercase px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#0F5132]">
              UC-25 • Audit Trail Sistem
            </span>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
              🔒 Read-Only / Immutable
            </span>
          </div>
          <h1 className="text-2xl font-bold text-[#0B1C30] mt-1.5">Jurnal Audit Trail Aktivitas Sistem</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Catatan transaksi sistem bersifat <strong>immutable</strong> (hanya baca, tidak dapat diubah atau dihapus).
          </p>
        </div>
        <div className="text-right">
          <div className="text-xs text-gray-500">Total Catatan Tercatat</div>
          <div className="text-2xl font-extrabold text-[#0F5132]">{pagination.total}</div>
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
          <div className="p-12 text-center">
            <h3 className="text-base font-bold text-[#0B1C30]">Belum ada catatan audit</h3>
            <p className="text-sm text-gray-500 mt-1">
              Tidak ditemukan aktivitas sistem yang cocok dengan filter terpilih.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs font-bold text-gray-500 uppercase border-b border-gray-200">
                <tr>
                  <th className="px-4 py-3.5">Waktu</th>
                  <th className="px-4 py-3.5">Pengguna</th>
                  <th className="px-4 py-3.5">Jenis Aktivitas</th>
                  <th className="px-4 py-3.5">Objek</th>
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
                    <td className="px-4 py-3 text-xs text-gray-700 font-mono">
                      {item.objek_diubah || '-'}
                      {item.id_objek ? ` #${item.id_objek}` : ''}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600 max-w-sm">
                      <p className="line-clamp-2">{item.keterangan || '-'}</p>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleOpenDetail(item)}
                        className="px-3 py-1.5 rounded-lg border border-[#0F5132] text-[#0F5132] hover:bg-[#0F5132] hover:text-white text-xs font-bold cursor-pointer"
                      >
                        Detail JSON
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
          <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-600">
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

      {/* Modal Detail Aktivitas & Diff JSON */}
      {selectedDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#0F5132]">
                  DETAIL AUDIT TRAIL #{selectedDetail.id_aktivitas} • READ-ONLY
                </span>
                <h3 className="text-lg font-bold text-[#0B1C30]">{selectedDetail.jenis_aktivitas}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="w-8 h-8 rounded-lg hover:bg-gray-100 text-gray-500 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 flex flex-col gap-5">
              {detailLoading && <p className="text-xs text-gray-400">Menyinkronkan detail...</p>}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs bg-gray-50 p-4 rounded-xl border border-gray-200">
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

              {/* Ringkasan Field Berubah */}
              {collectDiffKeys(selectedDetail.data_sebelum, selectedDetail.data_sesudah).length > 0 && (
                <div className="border border-gray-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-2 bg-gray-50 border-b border-gray-200 text-xs font-bold text-[#0B1C30]">
                    Ringkasan Perbandingan Field
                  </div>
                  <table className="w-full text-xs">
                    <thead className="bg-gray-50/60 text-left text-gray-500 font-bold">
                      <tr>
                        <th className="px-3 py-2">Field</th>
                        <th className="px-3 py-2">Data Sebelum</th>
                        <th className="px-3 py-2">Data Sesudah</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {collectDiffKeys(selectedDetail.data_sebelum, selectedDetail.data_sesudah).map((key) => {
                        const beforeVal = selectedDetail.data_sebelum?.[key];
                        const afterVal = selectedDetail.data_sesudah?.[key];
                        const changed = JSON.stringify(beforeVal) !== JSON.stringify(afterVal);
                        return (
                          <tr key={key} className={changed ? 'bg-amber-50/50' : ''}>
                            <td className="px-3 py-2 font-mono font-semibold text-[#0B1C30]">{key}</td>
                            <td className="px-3 py-2 text-red-700 font-mono break-all">
                              {beforeVal === undefined ? '-' : JSON.stringify(beforeVal)}
                            </td>
                            <td className="px-3 py-2 text-[#0F5132] font-mono break-all">
                              {afterVal === undefined ? '-' : JSON.stringify(afterVal)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Side-by-side Raw JSON */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-bold text-red-800 uppercase">Data Sebelum (JSON)</span>
                  <pre className="p-4 rounded-xl bg-slate-900 text-red-200 text-xs overflow-x-auto max-h-72 font-mono">
                    {selectedDetail.data_sebelum
                      ? JSON.stringify(selectedDetail.data_sebelum, null, 2)
                      : '// null (tidak ada data sebelumnya)'}
                  </pre>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-bold text-[#0F5132] uppercase">Data Sesudah (JSON)</span>
                  <pre className="p-4 rounded-xl bg-slate-900 text-emerald-200 text-xs overflow-x-auto max-h-72 font-mono">
                    {selectedDetail.data_sesudah
                      ? JSON.stringify(selectedDetail.data_sesudah, null, 2)
                      : '// null (tidak ada data sesudah)'}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

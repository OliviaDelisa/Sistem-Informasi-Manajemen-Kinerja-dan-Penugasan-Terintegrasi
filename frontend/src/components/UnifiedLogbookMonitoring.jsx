import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { API_BASE_URL } from '../services/apiConfig';
import {
  fetchMonitoringLogbooks,
  fetchLogbookDetail,
  validateLogbookApi,
} from '../services/logbookApi';
import { useNotification } from '../context/NotificationContext';
import LogbookFatalRejectModal from './LogbookFatalRejectModal';

function StatusBadge({ statusKey, statusLabel }) {
  if (statusKey === 'sah') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
        ✓ {statusLabel || 'Tervalidasi'}
      </span>
    );
  }
  if (statusKey === 'dikembalikan') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
        ✕ {statusLabel || 'Ditolak'}
      </span>
    );
  }
  if (statusKey === 'revisi') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
        ✎ {statusLabel || 'Revisi'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
      ⏳ {statusLabel || 'Menunggu Validasi'}
    </span>
  );
}

export default function UnifiedLogbookMonitoring({ user, onQueueCountChange }) {
  const userId = user?.id ?? user?.id_pengguna;
  const { showSuccess, showError } = useNotification();

  const [rows, setRows] = useState([]);
  const [readOnly, setReadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filter & Tab state (seragam untuk seluruh role atasan)
  const [statusTab, setStatusTab] = useState('Menunggu Validasi');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('Semua');
  const [divisionFilter, setDivisionFilter] = useState('Semua');
  const [ownerFilter, setOwnerFilter] = useState('Semua');
  const [dateFilter, setDateFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');

  // Detail & Validasi Modal state (tunggal untuk seluruh role)
  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [reviseModalOpen, setReviseModalOpen] = useState(false);
  const [reviseNote, setReviseNote] = useState('');
  const [reviseError, setReviseError] = useState('');

  const loadMonitoring = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetchMonitoringLogbooks(userId);
      const list = Array.isArray(res.data) ? res.data : [];
      const isRo = Boolean(res.readOnly);
      setRows(list);
      setReadOnly(isRo);
      if (isRo) {
        setStatusTab('Sudah Divalidasi');
      }
      if (typeof onQueueCountChange === 'function') {
        const actionableCount = list.filter(
          (item) => item.can_validate && item.statusKey !== 'sah' && item.statusKey !== 'dikembalikan'
        ).length;
        onQueueCountChange(actionableCount);
      }
    } catch (err) {
      setError(err.message || 'Gagal memuat daftar logbook bawahan.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [userId, onQueueCountChange]);

  useEffect(() => {
    loadMonitoring();
  }, [loadMonitoring]);

  const roleOptions = useMemo(() => {
    const set = new Set(rows.map((r) => r.roleBawahan).filter(Boolean));
    return Array.from(set);
  }, [rows]);

  const divisionOptions = useMemo(() => {
    const map = new Map();
    rows.forEach((r) => {
      if (r.idDivisi && r.divisi) map.set(String(r.idDivisi), r.divisi);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [rows]);

  const ownerOptions = useMemo(() => {
    const map = new Map();
    rows.forEach((r) => {
      if (r.idPemilik && r.namaBawahan) map.set(String(r.idPemilik), r.namaBawahan);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [rows]);

  const baseFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((item) => {
      const matchesSearch =
        !q ||
        [item.namaBawahan, item.jabatanBawahan, item.judul, item.uraian, item.divisi]
          .filter(Boolean)
          .some((f) => String(f).toLowerCase().includes(q));
      const matchesRole = roleFilter === 'Semua' || item.roleBawahan === roleFilter;
      const matchesDiv = divisionFilter === 'Semua' || String(item.idDivisi) === divisionFilter;
      const matchesOwner = ownerFilter === 'Semua' || String(item.idPemilik) === ownerFilter;
      const matchesDate = !dateFilter || item.tglRaw === dateFilter;
      const matchesPeriod = !periodFilter || String(item.tglRaw || '').slice(0, 7) === periodFilter;
      return matchesSearch && matchesRole && matchesDiv && matchesOwner && matchesDate && matchesPeriod;
    });
  }, [rows, search, roleFilter, divisionFilter, ownerFilter, dateFilter, periodFilter]);

  const pendingCount = useMemo(
    () =>
      baseFiltered.filter(
        (item) => item.statusKey === 'review' || item.statusKey === 'revisi'
      ).length,
    [baseFiltered]
  );

  const validatedCount = useMemo(
    () => baseFiltered.filter((item) => item.statusKey === 'sah').length,
    [baseFiltered]
  );

  const displayedRows = useMemo(() => {
    if (readOnly) {
      return baseFiltered.filter((item) => item.statusKey === 'sah');
    }
    if (statusTab === 'Menunggu Validasi') {
      return baseFiltered.filter((item) => item.statusKey === 'review' || item.statusKey === 'revisi');
    }
    if (statusTab === 'Sudah Divalidasi') {
      return baseFiltered.filter((item) => item.statusKey === 'sah');
    }
    return baseFiltered;
  }, [baseFiltered, readOnly, statusTab]);

  const openDetail = async (idLogbook) => {
    setDetailLoading(true);
    setDetailError('');
    setDetailData({ loadingPlaceholder: true, id: idLogbook });
    try {
      const res = await fetchLogbookDetail(idLogbook, userId);
      setDetailData(res.data || res);
    } catch (err) {
      setDetailError(err.message || 'Gagal memuat detail logbook.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleOpenAttachment = async (idLogbook, idBukti, fileName) => {
    try {
      const res = await fetch(
        `${API_BASE_URL}/logbook/${encodeURIComponent(idLogbook)}/bukti/${encodeURIComponent(idBukti)}?viewerId=${encodeURIComponent(userId)}`,
        { headers: { 'x-user-id': String(userId) } }
      );
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || 'Gagal membuka lampiran logbook.');
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const isPreviewable =
        blob.type === 'application/pdf' ||
        blob.type.startsWith('image/') ||
        /\.(pdf|png|jpe?g)$/i.test(fileName || '');
      if (isPreviewable) {
        window.open(blobUrl, '_blank', 'noopener,noreferrer');
      } else {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = fileName || 'lampiran-logbook';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
      showError(err.message || 'Gagal membuka file lampiran.');
    }
  };

  const handleApprove = async () => {
    const lb = detailData?.logbook;
    const targetId = lb?.id ?? lb?.id_logbook;
    if (!targetId) return;
    setSubmitting(true);
    try {
      const res = await validateLogbookApi(targetId, { action: 'approve' }, userId);
      showSuccess(res.message || 'Logbook berhasil disetujui.');
      setDetailData(null);
      await loadMonitoring();
    } catch (err) {
      showError(err.message || 'Gagal menyetujui logbook.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRejectSubmit = async (payload) => {
    const lb = detailData?.logbook;
    const targetId = lb?.id ?? lb?.id_logbook;
    if (!targetId) return;
    const res = await validateLogbookApi(targetId, payload, userId);
    showSuccess(res.message || 'Logbook berhasil ditolak.');
    setRejectModalOpen(false);
    setDetailData(null);
    await loadMonitoring();
  };

  const handleReviseSubmit = async (e) => {
    e.preventDefault();
    const lb = detailData?.logbook;
    const targetId = lb?.id ?? lb?.id_logbook;
    if (!targetId) return;
    if (!reviseNote.trim()) {
      setReviseError('Catatan revisi wajib diisi agar pegawai mengetahui bagian yang perlu diperbaiki.');
      return;
    }
    setSubmitting(true);
    setReviseError('');
    try {
      const res = await validateLogbookApi(
        targetId,
        { action: 'revise', reason: reviseNote.trim() },
        userId
      );
      showSuccess(res.message || 'Permintaan revisi logbook telah dikirim ke pegawai.');
      setReviseModalOpen(false);
      setReviseNote('');
      setDetailData(null);
      await loadMonitoring();
    } catch (err) {
      setReviseError(err.message || 'Gagal mengirim permintaan revisi logbook.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setRoleFilter('Semua');
    setDivisionFilter('Semua');
    setOwnerFilter('Semua');
    setDateFilter('');
    setPeriodFilter('');
  };

  const activeLogbook = detailData?.logbook;
  const activeCanValidate = Boolean(
    activeLogbook?.can_validate &&
      activeLogbook?.statusKey !== 'sah' &&
      activeLogbook?.statusKey !== 'dikembalikan'
  );

  return (
    <div className="space-y-5">
      {/* Header Seragam */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            {readOnly ? 'Monitoring Logbook Bawahan' : 'Validasi Logbook Bawahan'}
          </h1>
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
            {displayedRows.length} Berkas
          </span>
        </div>
        {readOnly && (
          <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[#0F5132] text-xs font-bold">
            Mode Monitoring (Read-Only)
          </span>
        )}
      </div>

      {/* Filter Bar Seragam */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama pegawai, jabatan, atau uraian kegiatan..."
          className="sm:col-span-2 xl:col-span-4 w-full px-3 py-2.5 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-[#0F5132]"
        />

        {roleOptions.length > 1 && (
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2.5 border border-emerald-200 rounded-xl text-xs font-semibold text-[#0F5132] bg-emerald-50/40"
          >
            <option value="Semua">Semua Role</option>
            {roleOptions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        )}

        {divisionOptions.length > 1 && (
          <select
            value={divisionFilter}
            onChange={(e) => setDivisionFilter(e.target.value)}
            className="px-3 py-2.5 border border-slate-200 rounded-xl text-xs bg-white"
          >
            <option value="Semua">Semua Divisi</option>
            {divisionOptions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        )}

        <select
          value={ownerFilter}
          onChange={(e) => setOwnerFilter(e.target.value)}
          className="px-3 py-2.5 border border-slate-200 rounded-xl text-xs bg-white"
        >
          <option value="Semua">Semua Pegawai</option>
          {ownerOptions.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>

        <label className="flex items-center gap-2 text-[11px] text-slate-500">
          Tanggal
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="min-w-0 flex-1 px-2.5 py-2 border border-slate-200 rounded-xl text-xs text-slate-700"
          />
        </label>

        <label className="flex items-center gap-2 text-[11px] text-slate-500">
          Periode
          <input
            type="month"
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="min-w-0 flex-1 px-2.5 py-2 border border-slate-200 rounded-xl text-xs text-slate-700"
          />
        </label>

        <button
          type="button"
          onClick={resetFilters}
          className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 bg-slate-50 hover:bg-slate-100 border border-slate-200 cursor-pointer"
        >
          Hapus Filter
        </button>
      </div>

      {/* Tab Status Seragam (Dekan khusus Sudah Divalidasi) */}
      {!readOnly && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-2xs"
          role="tablist"
        >
          {[
            { label: 'Menunggu Validasi', count: pendingCount },
            { label: 'Sudah Divalidasi', count: validatedCount },
            { label: 'Semua', count: baseFiltered.length },
          ].map(({ label, count }) => {
            const active = statusTab === label;
            return (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusTab(label)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
                  active ? 'bg-[#0F5132] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span>{label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadMonitoring}
            className="px-3 py-1 rounded-lg bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* Tabel Daftar Logbook Seragam (Dengan Kolom No.) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-x-auto">
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead className="bg-emerald-50/85 border-b border-emerald-200/80 text-[#0F5132] font-bold uppercase tracking-wider text-[11px]">
            <tr>
              <th className="px-4 py-3.5 w-12 text-center">No.</th>
              <th className="px-4 py-3.5">Pegawai &amp; Jabatan</th>
              <th className="px-4 py-3.5 whitespace-nowrap">Tanggal (WIB)</th>
              <th className="px-4 py-3.5">Uraian Kegiatan</th>
              <th className="px-4 py-3.5">Status</th>
              <th className="px-4 py-3.5 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-700">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                  Memuat daftar logbook bawahan...
                </td>
              </tr>
            ) : displayedRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                  Tidak ada logbook yang sesuai dengan filter saat ini.
                </td>
              </tr>
            ) : (
              displayedRows.map((item, idx) => {
                const canActNow =
                  Boolean(item.can_validate) &&
                  item.statusKey !== 'sah' &&
                  item.statusKey !== 'dikembalikan';
                return (
                  <tr
                    key={item.id}
                    onClick={() => openDetail(item.id)}
                    className="hover:bg-emerald-50/35 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3.5 text-center font-bold text-slate-500">{idx + 1}</td>
                    <td className="px-4 py-3.5">
                      <div className="font-bold text-slate-900">{item.namaBawahan}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {item.jabatanBawahan} · {item.divisi}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="font-semibold text-slate-800">{item.tanggal}</div>
                      <div className="text-[10.5px] text-slate-400">{item.waktu || '08:00 - 16:00'}</div>
                    </td>
                    <td className="px-4 py-3.5 max-w-sm">
                      <div className="font-bold text-slate-900 truncate">{item.judul}</div>
                      <p className="text-[11px] text-slate-600 line-clamp-2 mt-0.5">{item.uraian}</p>
                      {item.berkasNama && (
                        <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-100 text-[10.5px] font-semibold">
                          📄 {item.berkasNama}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <StatusBadge statusKey={item.statusKey} statusLabel={item.statusLabel} />
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDetail(item.id);
                        }}
                        className={`px-3.5 py-1.5 rounded-xl text-[11.5px] font-bold cursor-pointer transition-colors ${
                          canActNow
                            ? 'bg-[#0F5132] hover:bg-[#14532D] text-white shadow-xs'
                            : 'border border-emerald-200 bg-emerald-50 text-[#0F5132] hover:bg-emerald-100'
                        }`}
                      >
                        {canActNow ? 'Periksa & Validasi' : 'Lihat Detail'}
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Detail & Validasi Tunggal (Seragam untuk Semua Role) */}
      {detailData && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => !submitting && setDetailData(null)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-gradient-to-r from-[#0F5132] to-[#157347] text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-base">
                  Detail Logbook Bawahan {activeLogbook ? `#${activeLogbook.id}` : ''}
                </h3>
                {activeLogbook && (
                  <p className="text-xs text-emerald-100 mt-0.5">
                    {activeLogbook.nama_pegawai} · {activeLogbook.nama_jabatan}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => !submitting && setDetailData(null)}
                className="text-white/80 hover:text-white text-lg font-bold px-2 py-0.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[72vh] overflow-y-auto text-xs">
              {detailLoading ? (
                <div className="py-10 text-center text-slate-400">Memuat rincian logbook...</div>
              ) : detailError ? (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                  Gagal Memuat Detail Logbook — {detailError}
                </div>
              ) : activeLogbook ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-bold uppercase text-slate-400">Tanggal (WIB)</div>
                      <div className="font-bold text-slate-900 mt-0.5">
                        {activeLogbook.tanggalFormatted || activeLogbook.tglRaw}
                      </div>
                      <div className="text-[11px] text-slate-500">{activeLogbook.waktu}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-bold uppercase text-slate-400">Kategori</div>
                      <div className="font-bold text-slate-900 mt-0.5">{activeLogbook.kategori}</div>
                      <div className="text-[11px] text-slate-500">{activeLogbook.nama_unit}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-bold uppercase text-slate-400">Status Validasi</div>
                      <div className="mt-1">
                        <StatusBadge
                          statusKey={activeLogbook.statusKey}
                          statusLabel={activeLogbook.statusLabel}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                    <div className="text-[11px] font-bold uppercase text-slate-400">Judul &amp; Uraian Kegiatan</div>
                    <div className="text-sm font-extrabold text-slate-900">{activeLogbook.judul}</div>
                    <p className="text-slate-700 whitespace-pre-line leading-relaxed">{activeLogbook.uraian}</p>
                    {activeLogbook.hasil && (
                      <div className="pt-2 border-t border-slate-100 text-emerald-800 font-semibold">
                        🎯 Output / Hasil: {activeLogbook.hasil}
                      </div>
                    )}
                  </div>

                  {/* Lampiran / Bukti Kegiatan via Blob Terautentikasi */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase text-slate-500">
                      Bukti / Lampiran ({detailData.bukti?.length || 0})
                    </div>
                    {detailData.bukti?.length > 0 ? (
                      <div className="space-y-2">
                        {detailData.bukti.map((b) => (
                          <div
                            key={b.id_bukti}
                            className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-slate-800 truncate">📄 {b.nama_berkas}</div>
                              <div className="text-[10.5px] text-slate-500">
                                {b.ukuran_berkas} · Diunggah {b.tgl_unggah}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleOpenAttachment(activeLogbook.id, b.id_bukti, b.nama_berkas)}
                              className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-[#0F5132] hover:text-[#0F5132] text-slate-700 text-[11px] font-bold shrink-0 cursor-pointer"
                            >
                              👁 Lihat / Unduh
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-slate-400 italic">Tidak ada lampiran bukti kegiatan.</p>
                    )}
                  </div>
                </>
              ) : null}
            </div>

            {/* Footer Aksi Seragam — dikendalikan tunggal oleh detail.logbook.can_validate */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              {activeCanValidate ? (
                <>
                  <span className="text-[11px] text-slate-500 font-medium">
                    Periksa uraian &amp; lampiran sebelum memvalidasi logbook ini.
                  </span>
                  <div className="flex flex-wrap items-center gap-2 ml-auto">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setRejectModalOpen(true)}
                      className="px-4 py-2 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      ✕ Tolak
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setReviseNote('');
                        setReviseError('');
                        setReviseModalOpen(true);
                      }}
                      className="px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      ✎ Minta Revisi / Perbarui
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleApprove}
                      className="px-5 py-2 rounded-xl bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? 'Memproses...' : '✓ Setujui'}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[#0F5132] text-[11px] font-bold">
                    Mode Monitoring (Read-Only)
                  </span>
                  <button
                    type="button"
                    onClick={() => setDetailData(null)}
                    className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold cursor-pointer"
                  >
                    Tutup
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Permintaan Revisi / Perbarui Logbook (#19 & #20) */}
      {reviseModalOpen && (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => !submitting && setReviseModalOpen(false)}
        >
          <form
            onSubmit={handleReviseSubmit}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-4 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-amber-950">Minta Revisi / Perbarui Logbook</h3>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  Pegawai dapat memperbaiki dan mengirim ulang logbook ini ke antrean validasi Anda.
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setReviseModalOpen(false)}
                className="text-amber-800 hover:text-amber-950 font-bold text-lg px-1 cursor-pointer"
              >
                ×
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              {reviseError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                  {reviseError}
                </div>
              )}
              <div>
                <label className="block font-bold text-slate-800 mb-1.5">
                  Catatan Revisi untuk Pegawai <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={4}
                  required
                  value={reviseNote}
                  onChange={(e) => setReviseNote(e.target.value)}
                  placeholder="Tuliskan bagian uraian, kuantitas, atau bukti pendukung yang perlu diperbaiki..."
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white focus:border-amber-600 focus:outline-none text-xs text-slate-900"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setReviseModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Mengirim...' : 'Kirim Permintaan Revisi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Penolakan + Kesalahan Fatal Tunggal (Tahap 7C / 7F-2) */}
      <LogbookFatalRejectModal
        isOpen={rejectModalOpen}
        onClose={() => setRejectModalOpen(false)}
        logbookTitle={activeLogbook?.judul || activeLogbook?.uraian || ''}
        ownerName={activeLogbook?.nama_pegawai || ''}
        onSubmit={handleRejectSubmit}
      />
    </div>
  );
}

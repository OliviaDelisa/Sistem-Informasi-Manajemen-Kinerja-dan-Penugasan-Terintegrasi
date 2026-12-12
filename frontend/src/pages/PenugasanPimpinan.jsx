import { useNotification } from '../context/NotificationContext';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import CreateAssignmentModal from '../components/CreateAssignmentModal';
import DelegateModal from '../components/DelegateModal';
import DelegationActionButton from '../components/DelegationActionButton';
import CancelAssignmentModal from '../components/CancelAssignmentModal';
import AssignmentDetailModal from '../components/AssignmentDetailModal';
import AttachmentButton from '../components/AttachmentButton';
import ReassignModal from '../components/ReassignModal';
import { getPriorityMeta, normalizePriorityKey, PRIORITY_OPTIONS } from '../components/priorityConfig';
import {
  canUserDelegate,
  filterAllowedTargets,
  getDelegationRuleSummary,
  getRoleDefinition,
} from '../components/roleConfig';
import {
  fetchBawahan,
  fetchDaftarPenugasan,
  createPenugasanApi,
  updatePenugasanApi,
  cancelPenugasanApi,
  delegatePenugasanApi,
  reassignPenugasanApi,
  fetchNotifikasi,
  markNotifikasiReadApi,
} from '../services/penugasanApi';

const BULAN_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatTanggalId(val) {
  if (!val) return '-';
  const s = String(val).slice(0, 10);
  const parts = s.split('-');
  if (parts.length !== 3) return s;
  const [y, m, d] = parts;
  return `${d} ${BULAN_ID[Number(m) - 1] || m} ${y}`;
}

function PriorityBadge({ priority }) {
  const meta = getPriorityMeta(priority);
  return (
    <span
      title={meta.fullLabel}
      className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${meta.badgeClass}`}
    >
      {meta.label}
    </span>
  );
}

function StatusBadge({ status }) {
  const styles = {
    Ditugaskan: 'bg-amber-50 text-amber-700 border-amber-200',
    Diterima: 'bg-sky-50 text-sky-700 border-sky-200',
    Dikerjakan: 'bg-sky-50 text-sky-700 border-sky-200',
    Selesai: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Ditolak: 'bg-rose-50 text-rose-700 border-rose-200',
    Dibatalkan: 'bg-slate-100 text-slate-600 border-slate-200',
  };
  return (
    <span className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${styles[status] || styles.Ditugaskan}`}>
      {status}
    </span>
  );
}

export default function PenugasanPimpinan({
  user,
  onOpenRiwayatDetail,
}) {
  const [tasks, setTasks] = useState([]);
  const [subordinates, setSubordinates] = useState([]);
  const [rejectionNotifications, setRejectionNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const { showSuccess } = useNotification();
  const setBanner = (msg) => { if (msg) showSuccess(msg); };

  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('Semua');
  const [filterUnit, setFilterUnit] = useState('Semua');
  const [filterPriority, setFilterPriority] = useState('Semua');
  const [sortByPriority, setSortByPriority] = useState(false);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [delegateItem, setDelegateItem] = useState(null);
  const [reassignItem, setReassignItem] = useState(null);
  const [cancelItem, setCancelItem] = useState(null);
  const [detailModalId, setDetailModalId] = useState(null);

  const userDef = useMemo(() => getRoleDefinition(user), [user]);
  const isDekan = userDef?.code === 'LEVEL_1_DEKAN';
  const isKasi = userDef?.code === 'LEVEL_4_KASI';

  const canDelegate = user ? canUserDelegate(user) : true;
  const allowedSubordinates = useMemo(
    () => (user ? filterAllowedTargets(user, subordinates) : subordinates),
    [user, subordinates]
  );
  const delegationRuleText = getDelegationRuleSummary(user);

  const loadData = useCallback(async () => {
    const uid = user?.id;
    if (!uid) {
      setTasks([]);
      setSubordinates([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [listData, bawahanData, notifData] = await Promise.all([
        fetchDaftarPenugasan(uid),
        fetchBawahan(uid),
        fetchNotifikasi(uid)
      ]);
      setTasks(listData.dikelola || []);
      setSubordinates(bawahanData || []);
      const unreadRejects = (notifData.data || []).filter(
        (n) => n.jenis === 'PENOLAKAN_TUGAS' && !n.sudah_dibaca
      );
      setRejectionNotifications(unreadRejects);
      window.dispatchEvent(new Event('simkp:notifikasi-updated'));
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  const handleDismissNotif = async (idNotifikasi) => {
    try {
      await markNotifikasiReadApi(idNotifikasi, user?.id);
      await loadData();
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadData();
  }, [loadData]);

  const totalAktif = tasks.filter((t) => !['Dibatalkan', 'Ditolak'].includes(t.status)).length;
  const menungguKonfirmasi = tasks.filter((t) => t.status === 'Ditugaskan').length;
  const dalamPengerjaan = tasks.filter((t) => ['Diterima', 'Dikerjakan'].includes(t.status)).length;
  const mendekatiDeadline = tasks.filter((t) => {
    if (['Selesai', 'Dibatalkan', 'Ditolak'].includes(t.status) || !t.tenggat) return false;
    const diffDays = (new Date(t.tenggat) - new Date()) / (1000 * 60 * 60 * 24);
    return diffDays <= 14;
  }).length;

  const uniqueRecipients = Array.from(new Set(tasks.map((t) => t.nama_penerima).filter(Boolean)));

  const filteredTasks = tasks
    .filter((t) => {
      const matchStatus = filterStatus === 'Semua' || t.status === filterStatus;
      const matchUnit = filterUnit === 'Semua' || t.nama_penerima === filterUnit || t.unit_penerima === filterUnit;
      const matchPriority =
        filterPriority === 'Semua' ||
        normalizePriorityKey(t.priority ?? t.prioritas) === filterPriority;
      const q = search.toLowerCase();
      const matchSearch =
        !q ||
        String(t.id_penugasan).includes(q) ||
        (t.deskripsi || '').toLowerCase().includes(q) ||
        (t.nama_penerima || '').toLowerCase().includes(q) ||
        (t.jabatan_penerima || '').toLowerCase().includes(q);
      return matchStatus && matchUnit && matchPriority && matchSearch;
    })
    .sort((a, b) => {
      if (!sortByPriority) return 0;
      const ra = getPriorityMeta(a.priority ?? a.prioritas).rank;
      const rb = getPriorityMeta(b.priority ?? b.prioritas).rank;
      return ra - rb || Number(b.id_penugasan) - Number(a.id_penugasan);
    });

  const handleSaveAssignment = async (payload) => {
    const uid = user?.id;
    if (!uid) throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
    if (editItem) {
      await updatePenugasanApi(editItem.id_penugasan, payload, uid);
      setBanner(`Penugasan #PN-${String(editItem.id_penugasan).padStart(3, '0')} diperbarui.`);
    } else {
      await createPenugasanApi(payload, uid);
      setBanner('Penugasan baru berhasil dibuat.');
    }
    await loadData();
  };

  const handleDelegate = async (idPenugasan, payload) => {
    const uid = user?.id;
    if (!uid) throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
    await delegatePenugasanApi(idPenugasan, payload, uid);
    setBanner(`Penugasan #PN-${String(idPenugasan).padStart(3, '0')} didelegasikan.`);
    await loadData();
  };

  const handleReassign = async (idPenugasan, payload) => {
    const uid = user?.id;
    if (!uid) throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
    const res = await reassignPenugasanApi(idPenugasan, payload, uid);
    setBanner(res.message || `Pelaksana penugasan #PN-${String(idPenugasan).padStart(3, '0')} berhasil dialihkan.`);
    await loadData();
  };

  const handleCancel = async (idPenugasan, alasanPembatalan) => {
    const uid = user?.id;
    if (!uid) throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
    await cancelPenugasanApi(
      idPenugasan,
      { alasan_pembatalan: alasanPembatalan },
      uid
    );
    setBanner(`Penugasan #PN-${String(idPenugasan).padStart(3, '0')} dibatalkan.`);
    await loadData();
  };

  return (
    <main data-work-page className="flex-1 p-6 md:p-8 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      {/* Clean Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            {isKasi ? 'Penugasan' : 'Manajemen Penugasan'}
          </h1>
          {delegationRuleText && (
            <div className="mt-1.5 inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-[#0F5132]">
              <span>🔒 Aturan Hierarki Delegasi:</span>
              <span>{delegationRuleText}</span>
            </div>
          )}
        </div>

        {canDelegate && (
          <button
            type="button"
            onClick={() => {
              setEditItem(null);
              setIsCreateOpen(true);
            }}
            className="h-8.5 px-3.5 rounded-xl bg-gradient-to-b from-[#115e36] to-[#0b4627] text-white text-[11.5px] font-semibold hover:from-[#157041] hover:to-[#0e5430] transition-all shadow-xs flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
          >
            <span>+ Buat Penugasan</span>
          </button>
        )}
      </div>

      {/* Panel Peringatan Notifikasi Penolakan Tugas dari Bawahan (1-Level Up) */}
      {rejectionNotifications.length > 0 && (
        <div className="flex flex-col gap-2.5">
          {rejectionNotifications.map((n) => {
            const matchedTask = tasks.find((t) => Number(t.id_penugasan) === Number(n.id_penugasan));
            return (
              <div
                key={n.id_notifikasi}
                className="p-4 rounded-xl bg-[#FFDAD6]/45 border border-[#BA1A1A]/35 text-[#93000A] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2 font-extrabold text-[#93000A]">
                    <span>⚠️ NOTIFIKASI PENOLAKAN TUGAS / DELEGASI</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-white/80 text-[#93000A] border border-[#BA1A1A]/20">
                      Dari: {n.nama_pengirim || 'Bawahan'} ({n.jabatan_pengirim || '1 Level di Bawah'})
                    </span>
                  </div>
                  <div className="font-bold text-[#0B1C30]">{n.judul}</div>
                  <div className="text-gray-800">{n.pesan}</div>
                  {n.alasan_penolakan && (
                    <div className="mt-1 p-2 rounded-lg bg-white/85 border border-[#BA1A1A]/25 text-[#93000A] font-semibold">
                      Alasan Penolakan: &ldquo;{n.alasan_penolakan}&rdquo;
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {matchedTask && canDelegate && matchedTask.delegation_ui_state === 'CAN_REDELEGATE' && (
                    <button
                      type="button"
                      onClick={() => setDelegateItem(matchedTask)}
                      className="px-3 py-1.5 rounded-lg bg-[#0F5132] text-white text-[11px] font-bold hover:bg-[#14532D] cursor-pointer"
                    >
                      ↱ Delegasikan Ulang
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDismissNotif(n.id_notifikasi)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-[#BA1A1A]/30 text-[#93000A] text-[11px] font-bold hover:bg-gray-50 cursor-pointer"
                  >
                    Tandai Dibaca
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500">Total Aktif</span>
          <div className="text-3xl font-extrabold text-slate-900 mt-2 tabular-nums">{totalAktif}</div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500">Menunggu Respons</span>
          <div className="text-3xl font-extrabold text-amber-600 mt-2 tabular-nums">{menungguKonfirmasi}</div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500">Dikerjakan</span>
          <div className="text-3xl font-extrabold text-sky-600 mt-2 tabular-nums">{dalamPengerjaan}</div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500">Mendekati Tenggat</span>
          <div className="text-3xl font-extrabold text-rose-600 mt-2 tabular-nums">{mendekatiDeadline}</div>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari ID, deskripsi, atau nama penerima..."
          className="flex-1 h-10 px-3.5 rounded-xl bg-slate-50/70 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F5132]"
        />

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="h-10 px-3 rounded-xl bg-slate-50/70 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-[#0F5132]"
          >
            <option value="Semua">Semua Status</option>
            <option value="Ditugaskan">Ditugaskan</option>
            <option value="Diterima">Diterima</option>
            <option value="Dikerjakan">Dikerjakan</option>
            <option value="Selesai">Selesai</option>
            <option value="Ditolak">Ditolak</option>
            <option value="Dibatalkan">Dibatalkan</option>
          </select>

          <select
            value={filterUnit}
            onChange={(e) => setFilterUnit(e.target.value)}
            className="h-10 px-3 rounded-xl bg-slate-50/70 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-[#0F5132]"
          >
            <option value="Semua">Semua Penerima</option>
            {uniqueRecipients.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <select
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
            className="h-10 px-3 rounded-xl bg-slate-50/70 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:bg-white focus:border-[#0F5132]"
          >
            <option value="Semua">Semua Prioritas</option>
            {PRIORITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setSortByPriority((v) => !v)}
            className={`h-10 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
              sortByPriority
                ? 'bg-rose-50 border-rose-300 text-rose-800'
                : 'bg-slate-50/70 border-slate-200 text-slate-700 hover:bg-white'
            }`}
          >
            {sortByPriority ? '↓ Mendesak Teratas' : '⇅ Urut Prioritas'}
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Daftar penugasan">
          <table className="w-full text-left border-collapse max-sm:min-w-[600px]">
            <thead>
              <tr className="bg-emerald-50/85 border-b border-emerald-200/80 text-[11px] font-bold text-[#0F5132] uppercase tracking-wider">
                <th className="py-3.5 px-5">Tanggal Dibuat</th>
                <th className="py-3.5 px-4">Penerima</th>
                <th className="py-3.5 px-4">Deskripsi</th>
                <th className="py-3.5 px-4">Prioritas</th>
                <th className="py-3.5 px-4">Tenggat</th>
                <th className="py-3.5 px-4">Progres</th>
                <th className="py-3.5 px-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Memuat data penugasan...
                  </td>
                </tr>
              ) : filteredTasks.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Tidak ada data penugasan.
                  </td>
                </tr>
              ) : (
                filteredTasks.map((t) => {
                  const isClosed = ['Selesai', 'Dibatalkan'].includes(t.status);
                  return (
                    <tr key={t.id_penugasan} className="hover:bg-slate-50/70 transition-colors align-top">
                      {/* FR-03 (#43): Kolom Tanggal Penugasan Dibuat menggantikan kolom ID */}
                      <td className="py-4 px-5 whitespace-nowrap">
                        <span className="font-bold text-slate-800">
                          {formatTanggalId(t.tgl_penugasan)}
                        </span>
                      </td>

                      <td className="py-4 px-4">
                        <div className="font-bold text-slate-900">{t.nama_penerima}</div>
                        <div className="text-[11px] text-slate-500">
                          {t.jabatan_penerima} · {t.unit_penerima}
                        </div>
                        {t.pelaksana_aktif_nama && t.pelaksana_aktif_nama !== t.nama_penerima ? (
                          <div className="mt-1 inline-block px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[#0F5132] text-[10px] font-semibold">
                            Pelaksana Aktif: {t.pelaksana_aktif_nama}
                          </div>
                        ) : t.didelegasikan_ke_nama ? (
                          <div className="mt-1 inline-block px-2 py-0.5 rounded-md bg-emerald-50 text-[#0F5132] text-[10px] font-semibold">
                            ↳ {t.didelegasikan_ke_nama}
                          </div>
                        ) : null}
                      </td>

                      <td className="py-4 px-4 max-w-md">
                        <div className="font-semibold text-slate-900 leading-relaxed">{t.deskripsi}</div>
                        {t.attachment_url && (
                          <div className="mt-1.5">
                            <AttachmentButton
                              assignmentId={t.id_penugasan}
                              userId={user?.id}
                              attachmentName={t.attachment_name}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[#0F5132] text-[10.5px] font-semibold hover:bg-emerald-100 cursor-pointer disabled:opacity-60"
                            />
                          </div>
                        )}
                        {t.status === 'Ditolak' && t.alasan_penolakan && (
                          <div className="mt-1.5 p-2 rounded-lg bg-rose-50 text-rose-700 text-[11px]">
                            <strong>Ditolak:</strong> {t.alasan_penolakan}
                          </div>
                        )}
                        {t.status === 'Dibatalkan' && t.alasan_pembatalan && (
                          <div className="mt-1.5 p-2 rounded-lg bg-slate-100 text-slate-600 text-[11px]">
                            <strong>Dibatalkan:</strong> {t.alasan_pembatalan}
                          </div>
                        )}
                      </td>

                      <td className="py-4 px-4 whitespace-nowrap">
                        <PriorityBadge priority={t.prioritas} />
                      </td>

                      <td className="py-4 px-4 whitespace-nowrap font-semibold text-slate-800">
                        {t.tenggat ? String(t.tenggat).slice(0, 10) : '-'}
                      </td>

                      {/* FR-03 (#41): Bersihkan area bawah progress bar agar tabel rapi */}
                      <td className="py-4 px-4 w-44">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <StatusBadge status={t.status} />
                          <span className="text-[11px] font-bold text-slate-800">{t.persen_progres || 0}%</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0F5132]"
                            style={{ width: `${t.persen_progres || 0}%` }}
                          />
                        </div>
                      </td>

                      <td className="py-4 px-5 text-right whitespace-nowrap">
                        {!isClosed ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditItem(t);
                                setIsCreateOpen(true);
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-[11px] font-semibold cursor-pointer"
                            >
                              Ubah
                            </button>
                            {/* FR-04 (#42): Pada tampilan Dekan, tombol Delegasikan diganti Lihat Detail berisi rincian aktivitas progress */}
                            {isDekan ? (
                              <button
                                type="button"
                                onClick={() => setDetailModalId(t.id_penugasan)}
                                className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[#0F5132] hover:bg-emerald-100 text-[11px] font-bold cursor-pointer"
                              >
                                Lihat Detail
                              </button>
                            ) : (
                              canDelegate && (
                                <DelegationActionButton
                                  task={t}
                                  onClick={() => setDelegateItem(t)}
                                />
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => setReassignItem(t)}
                              title="Alihkan / Ganti Pelaksana (Salah Pilih atau Alih Tugas Tengah Jalan)"
                              className="px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 text-[11px] font-bold cursor-pointer"
                            >
                              Alihkan
                            </button>
                            <button
                              type="button"
                              onClick={() => setCancelItem(t)}
                              className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-[11px] font-semibold cursor-pointer"
                            >
                              Batalkan
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              isDekan
                                ? setDetailModalId(t.id_penugasan)
                                : onOpenRiwayatDetail && onOpenRiwayatDetail(t.id_penugasan)
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[#0F5132] hover:bg-emerald-100 text-[11px] font-bold cursor-pointer"
                          >
                            Lihat Detail
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <CreateAssignmentModal
        isOpen={isCreateOpen}
        onClose={() => {
          setIsCreateOpen(false);
          setEditItem(null);
        }}
        subordinates={allowedSubordinates}
        currentUser={user}
        editData={editItem}
        onSubmit={handleSaveAssignment}
      />

      <DelegateModal
        isOpen={Boolean(delegateItem)}
        onClose={() => setDelegateItem(null)}
        assignment={delegateItem}
        subordinates={allowedSubordinates}
        currentUser={user}
        onDelegate={handleDelegate}
      />

      <CancelAssignmentModal
        isOpen={Boolean(cancelItem)}
        onClose={() => setCancelItem(null)}
        assignment={cancelItem}
        onCancel={handleCancel}
      />

      <AssignmentDetailModal
        isOpen={Boolean(detailModalId)}
        onClose={() => setDetailModalId(null)}
        assignmentId={detailModalId}
        userId={user?.id}
      />

      <ReassignModal
        isOpen={Boolean(reassignItem)}
        onClose={() => setReassignItem(null)}
        task={reassignItem}
        currentUser={user}
        subordinates={allowedSubordinates}
        onSubmit={handleReassign}
      />
    </main>
  );
}

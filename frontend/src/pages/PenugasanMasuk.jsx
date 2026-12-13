import { useNotification } from '../context/NotificationContext';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import CreateAssignmentModal from '../components/CreateAssignmentModal';
import DelegateModal from '../components/DelegateModal';
import DelegationActionButton from '../components/DelegationActionButton';
import AttachmentButton from '../components/AttachmentButton';
import RejectAssignmentModal from '../components/RejectAssignmentModal';
import UpdateProgressModal from '../components/UpdateProgressModal';
import {
  canUserDelegate,
  filterAllowedTargets,
  getDelegationRuleSummary,
} from '../components/roleConfig';
import {
  fetchDaftarPenugasan,
  fetchBawahan,
  createPenugasanApi,
  respondPenugasanApi,
  delegatePenugasanApi,
  updateProgresPenugasanApi,
  fetchNotifikasi,
  markNotifikasiReadApi,
} from '../services/penugasanApi';

import { getPriorityMeta } from '../components/priorityConfig';

function PriorityPill({ priority }) {
  const meta = getPriorityMeta(priority);
  return (
    <span title={meta.fullLabel} className={`inline-flex px-2.5 py-0.5 rounded-full border text-[10.5px] font-bold ${meta.badgeClass}`}>
      {meta.label}
    </span>
  );
}

function StatusPill({ status }) {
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

export default function PenugasanMasuk({ user, onOpenRiwayatDetail }) {
  const [tasks, setTasks] = useState([]);
  const [subordinates, setSubordinates] = useState([]);
  const [rejectionNotifications, setRejectionNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const { showSuccess, showError } = useNotification();
  const setBanner = (msg) => { if (msg) showSuccess(msg); };

  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('Semua');

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [delegateItem, setDelegateItem] = useState(null);
  const [rejectItem, setRejectItem] = useState(null);
  const [progressItem, setProgressItem] = useState(null);

  // Strict 1-Level Down RBAC: Level 4 (Staff/Tendik) tidak memiliki hak akses pembuatan tugas atau delegasi
  const canDelegate = canUserDelegate(user);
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
        canDelegate ? fetchBawahan(uid) : Promise.resolve([]),
        fetchNotifikasi(uid)
      ]);
      setTasks(listData.masuk || []);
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
  }, [user, canDelegate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const isTendik = user?.roleKey === 'tendik';
  const visibleTasks = isTendik ? tasks.filter((t) => t.status !== 'Dibatalkan') : tasks;

  const totalMasuk = visibleTasks.length;
  const menungguKonfirmasi = visibleTasks.filter((t) => t.status === 'Ditugaskan').length;
  const dalamPengerjaan = visibleTasks.filter((t) => ['Diterima', 'Dikerjakan'].includes(t.status)).length;

  const filteredTasks = visibleTasks.filter((t) => {
    const matchStatus = filterStatus === 'Semua' || t.status === filterStatus;
    const q = search.toLowerCase();
    const matchSearch =
      !q ||
      String(t.id_penugasan).includes(q) ||
      (t.deskripsi || '').toLowerCase().includes(q) ||
      (t.nama_pemberi || '').toLowerCase().includes(q);
    return matchStatus && matchSearch;
  });

  const handleCreateAssignment = async (payload) => {
    const uid = user?.id;
    await createPenugasanApi({ ...payload, id_pemberi: uid });
    setBanner('Penugasan baru untuk bawahan (1 level di bawah) berhasil dibuat dan dikirimkan.');
    await loadData();
  };

  const handleAccept = async (task) => {
    try {
      const uid = user?.id || task.id_penerima;
      await respondPenugasanApi(task.id_penugasan, {
        id_penerima: uid,
        keputusan: 'Terima',
      });
      setBanner(`Penugasan #PN-${String(task.id_penugasan).padStart(3, '0')} diterima.`);
      await loadData();
    } catch (err) {
      showError(err.message);
    }
  };

  const handleReject = async (idPenugasan, alasanPenolakan) => {
    const uid = user?.id;
    const res = await respondPenugasanApi(idPenugasan, {
      id_penerima: uid,
      keputusan: 'Tolak',
      alasan_penolakan: alasanPenolakan,
    });
    setBanner(
      res.message ||
        `Penugasan #PN-${String(idPenugasan).padStart(3, '0')} telah ditolak beserta alasannya dan notifikasi terkirim ke atasan langsung.`
    );
    await loadData();
  };

  const handleDelegate = async (idPenugasan, payload) => {
    const uid = user?.id;
    await delegatePenugasanApi(idPenugasan, {
      ...payload,
      id_pemberi_delegasi: uid,
    });
    setBanner(`Penugasan #PN-${String(idPenugasan).padStart(3, '0')} berhasil didelegasikan ke bawahan (1 level di bawah).`);
    await loadData();
  };

  const handleUpdateProgress = async (idPenugasan, payload) => {
    const uid = user?.id;
    const res = await updateProgresPenugasanApi(idPenugasan, {
      ...payload,
      id_pengguna: uid,
    });
    setBanner(
      res?.message ||
      `Progres penugasan #PN-${String(idPenugasan).padStart(3, '0')} berhasil diperbarui (${payload.persen_progres}%) dan otomatis disinkronkan ke atasan.`
    );
    await loadData();
  };

  const handleDismissNotif = async (idNotifikasi) => {
    try {
      await markNotifikasiReadApi(idNotifikasi, user?.id);
      await loadData();
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <main data-work-page className="flex-1 p-6 md:p-8 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Penugasan Masuk
          </h1>
        </div>
        {canDelegate && (
          <button
            type="button"
            onClick={() => setIsCreateOpen(true)}
            className="h-8.5 px-3.5 rounded-xl bg-gradient-to-b from-[#115e36] to-[#0b4627] text-white text-[11.5px] font-semibold hover:from-[#157041] hover:to-[#0e5430] transition-all shadow-xs flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
          >
            <span>+ Buat Penugasan Baru</span>
          </button>
        )}
      </div>

      {/* Panel Peringatan Notifikasi Penolakan Tugas dari Bawahan (1-Level Up) */}
      {rejectionNotifications.length > 0 && (
        <div className="flex flex-col gap-2.5">
          {rejectionNotifications.map((n) => {
            const matchedTask = tasks.find(
              (t) =>
                Number(t.id_penugasan) === Number(n.id_penugasan) ||
                Number(t.id_penugasan_anak_terakhir) === Number(n.id_penugasan)
            );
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

      {/* 3 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500">Total Tugas Masuk</span>
          <div className="text-3xl font-extrabold text-slate-900 mt-2 tabular-nums">{totalMasuk}</div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500">Menunggu Respons</span>
          <div className="text-3xl font-extrabold text-amber-600 mt-2 tabular-nums">{menungguKonfirmasi}</div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500">Dalam Pengerjaan</span>
          <div className="text-3xl font-extrabold text-sky-600 mt-2 tabular-nums">{dalamPengerjaan}</div>
        </div>
      </div>

      {/* Filter & Search */}
      <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {['Semua', 'Ditugaskan', 'Diterima', 'Dikerjakan', 'Selesai', 'Ditolak'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                filterStatus === st
                  ? 'bg-[#0F5132] text-white shadow-2xs'
                  : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari ID, deskripsi, atau pemberi..."
          className="w-full sm:w-68 h-10 px-3.5 rounded-xl bg-slate-50/70 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F5132]"
        />
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Daftar penugasan masuk">
          <table className="w-full text-left border-collapse max-sm:min-w-[600px]">
            <thead>
              <tr className="bg-emerald-50/85 border-b border-emerald-200/80 text-[11px] font-bold text-[#0F5132] uppercase tracking-wider">
                <th className="py-3.5 px-5 w-12">No</th>
                <th className="py-3.5 px-4">Deskripsi Penugasan</th>
                <th className="py-3.5 px-4">Pemberi Tugas</th>
                <th className="py-3.5 px-4">Prioritas &amp; Tenggat</th>
                <th className="py-3.5 px-4">Status &amp; Progres</th>
                <th className="py-3.5 px-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Memuat daftar penugasan...
                  </td>
                </tr>
              ) : filteredTasks.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Tidak ada penugasan masuk.
                  </td>
                </tr>
              ) : (
                filteredTasks.map((t, idx) => {
                  const isDelegationRejected =
                    t.status_delegasi_terakhir === 'Ditolak' && t.alasan_penolakan_delegasi;
                  return (
                    <tr key={t.id_penugasan} className="hover:bg-slate-50/70 transition-colors align-top">
                      <td className="py-4 px-5 font-semibold text-slate-400">{idx + 1}</td>

                      <td className="py-4 px-4 max-w-md">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#0F5132]">
                            #PN-{String(t.id_penugasan).padStart(3, '0')}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            · {t.tgl_penugasan ? String(t.tgl_penugasan).slice(0, 10) : '-'}
                          </span>
                        </div>
                        <div className="font-semibold text-slate-900 mt-1 leading-relaxed">{t.deskripsi}</div>
                        {t.attachment_url && (
                          <div className="mt-1.5">
                            <AttachmentButton
                              assignmentId={t.id_penugasan}
                              userId={user?.id}
                              attachmentName={t.attachment_name}
                              labelPrefix="📎 Lihat / Unduh Lampiran:"
                            />
                          </div>
                        )}
                        {t.alasan_delegasi && (
                          <div className="mt-1.5 p-2 rounded-lg bg-emerald-50/70 border border-emerald-200/70 text-[11px] text-[#0F5132]">
                            <strong>Instruksi:</strong> {t.alasan_delegasi}
                          </div>
                        )}
                        {t.pelaksana_aktif_nama && t.pelaksana_aktif_nama !== t.nama_penerima && !isDelegationRejected ? (
                          <div className="mt-1.5 inline-block px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[#0F5132] text-[10px] font-semibold">
                            Pelaksana Aktif: {t.pelaksana_aktif_nama} ({t.status_delegasi_terakhir || t.status})
                          </div>
                        ) : t.didelegasikan_ke_nama && !isDelegationRejected ? (
                          <div className="mt-1.5 inline-block px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[#0F5132] text-[10px] font-semibold">
                            ↳ Didelegasikan ke: {t.didelegasikan_ke_nama} ({t.status_delegasi_terakhir || 'Ditugaskan'})
                          </div>
                        ) : null}
                        {isDelegationRejected && (
                          <div className="mt-1.5 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px]">
                            <div className="font-bold">
                              ⚠️ Delegasi Ditolak oleh {t.ditolak_oleh_delegasi_nama || t.didelegasikan_ke_nama}
                            </div>
                            <div className="mt-0.5">
                              <strong>Alasan Penolakan:</strong> {t.alasan_penolakan_delegasi}
                            </div>
                          </div>
                        )}
                        {t.status === 'Ditolak' && t.alasan_penolakan && (
                          <div className="mt-1.5 p-2 rounded-lg bg-rose-50 text-rose-700 text-[11px]">
                            <strong>Alasan Tolak:</strong> {t.alasan_penolakan}
                          </div>
                        )}
                      </td>

                      <td className="py-4 px-4">
                        <div className="font-bold text-slate-900">{t.nama_pemberi}</div>
                        <div className="text-[11px] text-slate-500">
                          {t.jabatan_pemberi} · {t.unit_pemberi}
                        </div>
                      </td>

                      <td className="py-4 px-4 whitespace-nowrap">
                        <PriorityPill priority={t.prioritas} />
                        <div className="text-[11px] font-semibold text-slate-700 mt-1.5">
                          {t.tenggat ? String(t.tenggat).slice(0, 10) : '-'}
                        </div>
                      </td>

                      <td className="py-4 px-4 w-52">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <StatusPill status={t.status} />
                          <span className="text-[11px] font-bold text-slate-800">{t.persen_progres || 0}%</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0F5132]"
                            style={{ width: `${t.persen_progres || 0}%` }}
                          />
                        </div>
                        {t.catatan_progres && (
                          <div className="text-[11px] text-slate-500 mt-1.5 line-clamp-2">{t.catatan_progres}</div>
                        )}
                      </td>

                      <td className="py-4 px-5 text-right whitespace-nowrap">
                        {/* FR-01 (#85): Saat status Ditugaskan, hanya tampilkan tombol Terima dan Tolak (Delegasikan disembunyikan hingga diterima) */}
                        {t.status === 'Ditugaskan' && (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleAccept(t)}
                              className="px-3 py-1.5 rounded-lg bg-[#0F5132] text-white text-[11px] font-bold hover:bg-[#146c43] cursor-pointer"
                            >
                              Terima
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectItem(t)}
                              className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-bold hover:bg-rose-100 cursor-pointer"
                            >
                              Tolak
                            </button>
                          </div>
                        )}

                        {(t.status === 'Diterima' || t.status === 'Dikerjakan') && (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {t.can_update_progress !== false && !t.has_active_delegation ? (
                              <button
                                type="button"
                                onClick={() => setProgressItem(t)}
                                className="px-3 py-1.5 rounded-lg bg-[#0F5132] text-white text-[11px] font-bold hover:bg-[#146c43] cursor-pointer"
                              >
                                Progres
                              </button>
                            ) : (
                              <span
                                title="Tugas sudah didelegasikan — progres otomatis mengikuti pembaruan bawahan"
                                className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 text-[10.5px] font-semibold"
                              >
                                Progres dari bawahan
                              </span>
                            )}
                            {canDelegate && (
                              <DelegationActionButton
                                task={t}
                                onClick={() => setDelegateItem(t)}
                              />
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenRiwayatDetail && onOpenRiwayatDetail(t.id_penugasan)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
                            >
                              Rincian
                            </button>
                          </div>
                        )}

                        {['Selesai', 'Ditolak', 'Dibatalkan'].includes(t.status) && (
                          <button
                            type="button"
                            onClick={() => onOpenRiwayatDetail && onOpenRiwayatDetail(t.id_penugasan)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
                          >
                            Rincian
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

      {/* Modal Buat Penugasan Baru (UC-04) untuk Kepala Kantor -> Kasi & Kasi -> Staff */}
      <CreateAssignmentModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        subordinates={allowedSubordinates}
        currentUser={user}
        editData={null}
        onSubmit={handleCreateAssignment}
      />
      <DelegateModal
        isOpen={Boolean(delegateItem)}
        onClose={() => setDelegateItem(null)}
        assignment={delegateItem}
        subordinates={allowedSubordinates}
        currentUser={user}
        onDelegate={handleDelegate}
      />

      <RejectAssignmentModal
        isOpen={Boolean(rejectItem)}
        onClose={() => setRejectItem(null)}
        assignment={rejectItem}
        onReject={handleReject}
      />

      <UpdateProgressModal
        isOpen={Boolean(progressItem)}
        onClose={() => setProgressItem(null)}
        assignment={progressItem}
        onUpdateProgress={handleUpdateProgress}
      />
    </main>
  );
}

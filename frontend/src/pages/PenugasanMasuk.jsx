import React, { useState, useEffect, useCallback } from 'react';
import DelegateModal from '../components/DelegateModal';
import RejectAssignmentModal from '../components/RejectAssignmentModal';
import UpdateProgressModal from '../components/UpdateProgressModal';
import {
  fetchDaftarPenugasan,
  fetchBawahan,
  respondPenugasanApi,
  delegatePenugasanApi,
  updateProgresPenugasanApi,
} from '../services/penugasanApi';

function PriorityPill({ priority }) {
  const styles = {
    Tinggi: 'bg-rose-50 text-rose-700 border-rose-200',
    Sedang: 'bg-amber-50 text-amber-700 border-amber-200',
    Rendah: 'bg-sky-50 text-sky-700 border-sky-200',
  };
  return (
    <span className={`inline-flex px-2.5 py-0.5 rounded-full border text-[10.5px] font-bold ${styles[priority] || styles.Sedang}`}>
      {priority}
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
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState('');

  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('Semua');

  const [delegateItem, setDelegateItem] = useState(null);
  const [rejectItem, setRejectItem] = useState(null);
  const [progressItem, setProgressItem] = useState(null);

  const canDelegate = user?.roleKey === 'kepalaKantor' || user?.roleKey === 'kasi' || user?.roleKey === 'dekan';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const uid = user?.id || 4;
      const [listData, bawahanData] = await Promise.all([
        fetchDaftarPenugasan(uid),
        canDelegate ? fetchBawahan(uid) : Promise.resolve([]),
      ]);
      setTasks(listData.masuk || []);
      setSubordinates(bawahanData || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [user, canDelegate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const totalMasuk = tasks.length;
  const menungguKonfirmasi = tasks.filter((t) => t.status === 'Ditugaskan').length;
  const dalamPengerjaan = tasks.filter((t) => ['Diterima', 'Dikerjakan'].includes(t.status)).length;

  const filteredTasks = tasks.filter((t) => {
    const matchStatus = filterStatus === 'Semua' || t.status === filterStatus;
    const q = search.toLowerCase();
    const matchSearch =
      !q ||
      String(t.id_penugasan).includes(q) ||
      (t.deskripsi || '').toLowerCase().includes(q) ||
      (t.nama_pemberi || '').toLowerCase().includes(q);
    return matchStatus && matchSearch;
  });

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
      alert(err.message);
    }
  };

  const handleReject = async (idPenugasan, alasanPenolakan) => {
    const uid = user?.id;
    await respondPenugasanApi(idPenugasan, {
      id_penerima: uid,
      keputusan: 'Tolak',
      alasan_penolakan: alasanPenolakan,
    });
    setBanner(`Penugasan #PN-${String(idPenugasan).padStart(3, '0')} ditolak.`);
    await loadData();
  };

  const handleDelegate = async (idPenugasan, payload) => {
    const uid = user?.id;
    await delegatePenugasanApi(idPenugasan, {
      ...payload,
      id_pemberi_delegasi: uid,
    });
    setBanner(`Penugasan #PN-${String(idPenugasan).padStart(3, '0')} didelegasikan.`);
    await loadData();
  };

  const handleUpdateProgress = async (idPenugasan, payload) => {
    const uid = user?.id;
    await updateProgresPenugasanApi(idPenugasan, {
      ...payload,
      id_pengguna: uid,
    });
    setBanner(`Progres #PN-${String(idPenugasan).padStart(3, '0')} diperbarui (${payload.persen_progres}%).`);
    await loadData();
  };

  return (
    <main className="flex-1 p-6 md:p-8 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
          Penugasan Masuk
        </h1>
      </div>

      {banner && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0F5132] text-xs font-semibold flex items-center justify-between">
          <span>✓ {banner}</span>
          <button onClick={() => setBanner('')} className="font-bold hover:underline ml-4 cursor-pointer">
            Tutup
          </button>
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
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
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
                filteredTasks.map((t, idx) => (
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
                      {t.alasan_delegasi && (
                        <div className="mt-1.5 p-2 rounded-lg bg-emerald-50/70 border border-emerald-200/70 text-[11px] text-[#0F5132]">
                          <strong>Instruksi:</strong> {t.alasan_delegasi}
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
                      {t.status === 'Ditugaskan' && (
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleAccept(t)}
                            className="px-3 py-1.5 rounded-lg bg-[#0F5132] text-white text-[11px] font-bold hover:bg-[#146c43] cursor-pointer"
                          >
                            Terima
                          </button>
                          {canDelegate && (
                            <button
                              type="button"
                              onClick={() => setDelegateItem(t)}
                              className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[#0F5132] text-[11px] font-bold hover:bg-emerald-100 cursor-pointer"
                            >
                              Delegasikan
                            </button>
                          )}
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
                          <button
                            type="button"
                            onClick={() => setProgressItem(t)}
                            className="px-3 py-1.5 rounded-lg bg-[#0F5132] text-white text-[11px] font-bold hover:bg-[#146c43] cursor-pointer"
                          >
                            Progres
                          </button>
                          {canDelegate && (
                            <button
                              type="button"
                              onClick={() => setDelegateItem(t)}
                              className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[#0F5132] text-[11px] font-semibold hover:bg-emerald-100 cursor-pointer"
                            >
                              Delegasikan
                            </button>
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
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <DelegateModal
        isOpen={Boolean(delegateItem)}
        onClose={() => setDelegateItem(null)}
        assignment={delegateItem}
        subordinates={subordinates}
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

import React, { useState, useEffect, useCallback } from 'react';
import CreateAssignmentModal from '../components/CreateAssignmentModal';
import DelegateModal from '../components/DelegateModal';
import CancelAssignmentModal from '../components/CancelAssignmentModal';
import {
  fetchBawahan,
  fetchDaftarPenugasan,
  createPenugasanApi,
  updatePenugasanApi,
  cancelPenugasanApi,
  delegatePenugasanApi,
} from '../services/penugasanApi';

function PriorityBadge({ priority }) {
  const styles = {
    Tinggi: 'bg-rose-50 text-rose-700 border-rose-200',
    Sedang: 'bg-amber-50 text-amber-700 border-amber-200',
    Rendah: 'bg-sky-50 text-sky-700 border-sky-200',
  };
  return (
    <span className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${styles[priority] || styles.Sedang}`}>
      {priority}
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
  prefillAssignment = null,
  onConsumePrefill = null,
}) {
  const [tasks, setTasks] = useState([]);
  const [subordinates, setSubordinates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState('');

  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('Semua');
  const [filterUnit, setFilterUnit] = useState('Semua');
  const [filterPriority, setFilterPriority] = useState('Semua');

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [spkPrefill, setSpkPrefill] = useState(null);
  const [delegateItem, setDelegateItem] = useState(null);
  const [cancelItem, setCancelItem] = useState(null);

  useEffect(() => {
    if (prefillAssignment) {
      setEditItem(null);
      setSpkPrefill(prefillAssignment);
      setIsCreateOpen(true);
      if (onConsumePrefill) onConsumePrefill();
    }
  }, [prefillAssignment, onConsumePrefill]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const uid = user?.id || 2;
      const [listData, bawahanData] = await Promise.all([
        fetchDaftarPenugasan(uid),
        fetchBawahan(uid),
      ]);
      setTasks(listData.dikelola || []);
      setSubordinates(bawahanData || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [user]);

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

  const filteredTasks = tasks.filter((t) => {
    const matchStatus = filterStatus === 'Semua' || t.status === filterStatus;
    const matchUnit = filterUnit === 'Semua' || t.nama_penerima === filterUnit || t.unit_penerima === filterUnit;
    const matchPriority = filterPriority === 'Semua' || t.prioritas === filterPriority;
    const q = search.toLowerCase();
    const matchSearch =
      !q ||
      String(t.id_penugasan).includes(q) ||
      (t.deskripsi || '').toLowerCase().includes(q) ||
      (t.nama_penerima || '').toLowerCase().includes(q) ||
      (t.jabatan_penerima || '').toLowerCase().includes(q);
    return matchStatus && matchUnit && matchPriority && matchSearch;
  });

  const handleSaveAssignment = async (payload) => {
    const uid = user?.id || 2;
    if (editItem) {
      await updatePenugasanApi(editItem.id_penugasan, { ...payload, id_pengguna: uid });
      setBanner(`Penugasan #PN-${String(editItem.id_penugasan).padStart(3, '0')} diperbarui.`);
    } else {
      await createPenugasanApi({ ...payload, id_pemberi: uid });
      setBanner('Penugasan baru berhasil dibuat.');
    }
    await loadData();
  };

  const handleDelegate = async (idPenugasan, payload) => {
    const uid = user?.id || 2;
    await delegatePenugasanApi(idPenugasan, { ...payload, id_pemberi_delegasi: uid });
    setBanner(`Penugasan #PN-${String(idPenugasan).padStart(3, '0')} didelegasikan.`);
    await loadData();
  };

  const handleCancel = async (idPenugasan, alasanPembatalan) => {
    const uid = user?.id || 2;
    await cancelPenugasanApi(idPenugasan, {
      id_pengguna: uid,
      alasan_pembatalan: alasanPembatalan,
    });
    setBanner(`Penugasan #PN-${String(idPenugasan).padStart(3, '0')} dibatalkan.`);
    await loadData();
  };

  return (
    <main className="flex-1 p-6 md:p-8 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      {/* Clean Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
          Manajemen Penugasan
        </h1>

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
      </div>

      {banner && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0F5132] text-xs font-semibold flex items-center justify-between">
          <span>✓ {banner}</span>
          <button onClick={() => setBanner('')} className="font-bold hover:underline ml-4 cursor-pointer">
            Tutup
          </button>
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
            <option value="Tinggi">Prioritas Tinggi</option>
            <option value="Sedang">Prioritas Sedang</option>
            <option value="Rendah">Prioritas Rendah</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3.5 px-5">ID</th>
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
                      <td className="py-4 px-5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenRiwayatDetail && onOpenRiwayatDetail(t.id_penugasan)}
                          className="font-bold text-[#0F5132] hover:underline cursor-pointer"
                        >
                          #PN-{String(t.id_penugasan).padStart(3, '0')}
                        </button>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {t.tgl_penugasan ? String(t.tgl_penugasan).slice(0, 10) : '-'}
                        </div>
                      </td>

                      <td className="py-4 px-4">
                        <div className="font-bold text-slate-900">{t.nama_penerima}</div>
                        <div className="text-[11px] text-slate-500">
                          {t.jabatan_penerima} · {t.unit_penerima}
                        </div>
                        {t.didelegasikan_ke_nama && (
                          <div className="mt-1 inline-block px-2 py-0.5 rounded-md bg-emerald-50 text-[#0F5132] text-[10px] font-semibold">
                            ↳ {t.didelegasikan_ke_nama}
                          </div>
                        )}
                      </td>

                      <td className="py-4 px-4 max-w-md">
                        <div className="font-semibold text-slate-900 leading-relaxed">{t.deskripsi}</div>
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
                        {t.catatan_progres && (
                          <div className="text-[10px] text-slate-500 mt-1 line-clamp-2">{t.catatan_progres}</div>
                        )}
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
                            <button
                              type="button"
                              onClick={() => setDelegateItem(t)}
                              className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[#0F5132] hover:bg-emerald-100 text-[11px] font-semibold cursor-pointer"
                            >
                              Delegasikan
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
                            onClick={() => onOpenRiwayatDetail && onOpenRiwayatDetail(t.id_penugasan)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-[11px] font-semibold cursor-pointer"
                          >
                            Riwayat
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
          setSpkPrefill(null);
        }}
        subordinates={subordinates}
        editData={editItem}
        prefillData={spkPrefill}
        onSubmit={handleSaveAssignment}
      />

      <DelegateModal
        isOpen={Boolean(delegateItem)}
        onClose={() => setDelegateItem(null)}
        assignment={delegateItem}
        subordinates={subordinates}
        onDelegate={handleDelegate}
      />

      <CancelAssignmentModal
        isOpen={Boolean(cancelItem)}
        onClose={() => setCancelItem(null)}
        assignment={cancelItem}
        onCancel={handleCancel}
      />
    </main>
  );
}

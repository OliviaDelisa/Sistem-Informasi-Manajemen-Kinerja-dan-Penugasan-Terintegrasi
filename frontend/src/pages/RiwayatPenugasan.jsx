import React, { useState, useEffect, useCallback } from 'react';
import { fetchRiwayatPenugasan, fetchDetailRiwayatPenugasan } from '../services/penugasanApi';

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

export default function RiwayatPenugasan({ user, initialSelectedId = null, onClearSelectedId }) {
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('Semua');

  const [selectedId, setSelectedId] = useState(initialSelectedId);
  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    if (initialSelectedId) {
      setSelectedId(initialSelectedId);
    }
  }, [initialSelectedId]);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchRiwayatPenugasan(user?.id || 2);
      setList(data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (!selectedId) {
      setDetailData(null);
      return;
    }
    let active = true;
    setDetailLoading(true);
    fetchDetailRiwayatPenugasan(selectedId)
      .then((res) => {
        if (active) setDetailData(res);
      })
      .catch((err) => console.error(err))
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId]);

  const filteredList = list.filter((item) => {
    const matchStatus = filterStatus === 'Semua' || item.status === filterStatus;
    const q = search.toLowerCase();
    const matchSearch =
      !q ||
      String(item.id_penugasan).includes(q) ||
      (item.deskripsi || '').toLowerCase().includes(q) ||
      (item.nama_penerima || '').toLowerCase().includes(q) ||
      (item.nama_pemberi || '').toLowerCase().includes(q);
    return matchStatus && matchSearch;
  });

  if (selectedId) {
    const task = detailData?.penugasan;
    const riwayat = detailData?.riwayat || [];
    const delegasi = detailData?.delegasi || [];
    const respons = detailData?.respons || [];

    return (
      <main className="flex-1 p-6 md:p-8 flex flex-col gap-6 max-w-7xl mx-auto w-full">
        <div>
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              if (onClearSelectedId) onClearSelectedId();
            }}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 mb-3 cursor-pointer"
          >
            ← Kembali
          </button>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Detail &amp; Lini Masa Penugasan
          </h1>
        </div>

        {detailLoading || !task ? (
          <div className="bg-white rounded-2xl p-10 border border-slate-200/80 text-center text-xs text-slate-400">
            Memuat lini masa penugasan...
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Summary Card */}
            <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-2xs flex flex-col gap-4 self-start">
              <div className="flex items-center justify-between">
                <span className="text-sm font-extrabold text-[#0F5132]">
                  #PN-{String(task.id_penugasan).padStart(3, '0')}
                </span>
                <StatusBadge status={task.status} />
              </div>

              <div>
                <span className="text-[10.5px] font-bold text-slate-400 uppercase">Deskripsi</span>
                <p className="text-sm font-bold text-slate-900 mt-1 leading-relaxed">
                  {task.deskripsi}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Pemberi</span>
                  <div className="font-bold text-slate-900 mt-0.5">{task.nama_pemberi}</div>
                  <div className="text-[11px] text-slate-500">{task.jabatan_pemberi}</div>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Penerima</span>
                  <div className="font-bold text-slate-900 mt-0.5">{task.nama_penerima}</div>
                  <div className="text-[11px] text-slate-500">{task.jabatan_penerima}</div>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Ditugaskan</span>
                  <div className="font-semibold text-slate-800 mt-0.5">
                    {task.tgl_penugasan ? String(task.tgl_penugasan).slice(0, 10) : '-'}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Tenggat</span>
                  <div className="font-semibold text-slate-800 mt-0.5">
                    {task.tenggat ? String(task.tenggat).slice(0, 10) : '-'}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <div className="flex justify-between text-xs font-bold mb-1.5">
                  <span className="text-slate-600">Progres</span>
                  <span className="text-[#0F5132]">{task.persen_progres || 0}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0F5132]"
                    style={{ width: `${task.persen_progres || 0}%` }}
                  />
                </div>
                {task.catatan_progres && (
                  <p className="text-xs text-slate-600 mt-2.5 bg-slate-50 p-3 rounded-xl border border-slate-100">
                    {task.catatan_progres}
                  </p>
                )}
              </div>

              {delegasi.length > 0 && (
                <div className="pt-3 border-t border-slate-100 flex flex-col gap-2">
                  <span className="text-[10px] font-bold text-slate-400 uppercase">
                    Pendelegasian ({delegasi.length})
                  </span>
                  {delegasi.map((d) => (
                    <div key={d.id_delegasi} className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/70 text-xs">
                      <div className="font-bold text-[#0F5132]">
                        {d.nama_pemberi_delegasi} → {d.nama_penerima_delegasi}
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5">{d.alasan_delegasi}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {d.waktu ? String(d.waktu).replace('T', ' ').slice(0, 19) : '-'}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {respons.length > 0 && (
                <div className="pt-3 border-t border-slate-100 flex flex-col gap-2">
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Respons</span>
                  {respons.map((rsp) => (
                    <div key={rsp.id_respons} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                      <div className="font-bold text-slate-900">
                        {rsp.nama_penerima}:{' '}
                        <span className={rsp.keputusan === 'Terima' ? 'text-[#0F5132]' : 'text-rose-600'}>
                          {rsp.keputusan}
                        </span>
                      </div>
                      {rsp.alasan_penolakan && (
                        <div className="text-[11px] text-rose-700 mt-0.5">{rsp.alasan_penolakan}</div>
                      )}
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {rsp.tgl_respons ? String(rsp.tgl_respons).replace('T', ' ').slice(0, 19) : '-'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Vertical Timeline */}
            <div className="lg:col-span-2 bg-white rounded-2xl p-6 border border-slate-200/80 shadow-2xs">
              <h2 className="text-sm font-bold text-slate-900 mb-5">Lini Masa Perubahan</h2>

              <div className="relative pl-6 border-l-2 border-emerald-200 flex flex-col gap-4">
                {riwayat.map((node, index) => (
                  <div key={node.id_riwayat || index} className="relative">
                    <span className="absolute -left-[31px] top-1.5 w-3.5 h-3.5 rounded-full bg-[#0F5132] ring-4 ring-emerald-50" />
                    <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200/80 flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {node.nama_pengguna}{' '}
                          <span className="text-slate-500 font-normal">({node.nama_jabatan})</span>
                        </span>
                        <span className="text-[11px] font-medium text-slate-400">
                          {node.waktu_perubahan ? String(node.waktu_perubahan).replace('T', ' ').slice(0, 19) : '-'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-semibold text-slate-700">
                          {node.status_lama ? `${node.status_lama} → ${node.status_baru}` : node.status_baru}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-[#0F5132] font-bold">
                          {node.progres ?? 0}%
                        </span>
                      </div>

                      {node.catatan && (
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">{node.catatan}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    );
  }

  return (
    <main className="flex-1 p-6 md:p-8 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
          Riwayat Penugasan
        </h1>
      </div>

      {/* Filter & Search */}
      <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {['Semua', 'Ditugaskan', 'Diterima', 'Dikerjakan', 'Selesai', 'Ditolak', 'Dibatalkan'].map((st) => (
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
          placeholder="Cari ID atau deskripsi..."
          className="w-full sm:w-68 h-10 px-3.5 rounded-xl bg-slate-50/70 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F5132]"
        />
      </div>

      {/* Cards Grid */}
      {loading ? (
        <div className="bg-white rounded-2xl p-10 text-center text-xs text-slate-400 border border-slate-200/80">
          Memuat riwayat penugasan...
        </div>
      ) : filteredList.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 text-center text-xs text-slate-400 border border-slate-200/80">
          Tidak ada riwayat penugasan.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredList.map((item) => (
            <div
              key={item.id_penugasan}
              className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs hover:border-emerald-300 hover:shadow-sm transition-all flex flex-col justify-between gap-4"
            >
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#0F5132]">
                    #PN-{String(item.id_penugasan).padStart(3, '0')}
                  </span>
                  <StatusBadge status={item.status} />
                </div>

                <h3 className="text-sm font-bold text-slate-900 leading-snug">{item.deskripsi}</h3>

                <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 mt-1">
                  <div>
                    <span className="text-slate-400">Pemberi:</span> <strong className="text-slate-800">{item.nama_pemberi}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Penerima:</span> <strong className="text-slate-800">{item.nama_penerima}</strong>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-2.5 text-slate-500">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-[#0F5132] font-bold">
                    {Number(item.jumlah_delegasi || 0)} Delegasi
                  </span>
                  <span>
                    {item.waktu_perubahan_terakhir
                      ? String(item.waktu_perubahan_terakhir).slice(0, 10)
                      : item.tgl_penugasan
                      ? String(item.tgl_penugasan).slice(0, 10)
                      : '-'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedId(item.id_penugasan)}
                  className="px-3.5 py-1.5 rounded-xl bg-[#0F5132] text-white text-xs font-bold hover:bg-[#146c43] transition-colors cursor-pointer"
                >
                  Lini Masa →
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}

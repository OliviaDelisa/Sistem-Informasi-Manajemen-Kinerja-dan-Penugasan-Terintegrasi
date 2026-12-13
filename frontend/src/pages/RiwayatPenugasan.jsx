import React, { useState, useEffect, useCallback } from 'react';
import {
  fetchRiwayatPenugasan,
  fetchDetailRiwayatPenugasan,
} from '../services/penugasanApi';
import AttachmentButton from '../components/AttachmentButton';

const BULAN_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatTanggalId(val) {
  if (!val) return '-';
  const s = String(val).slice(0, 10);
  const parts = s.split('-');
  if (parts.length !== 3) return s;
  const [y, m, d] = parts;
  return `${d} ${BULAN_ID[Number(m) - 1] || m} ${y}`;
}

function formatDateTimeId(val) {
  if (!val) return '-';
  const raw = String(val).trim();
  // Jika string ISO UTC (mengandung 'Z' atau offset zona waktu) atau Date object, konversi akurat ke WIB (Asia/Jakarta)
  if (val instanceof Date || /Z$|[+-]\d{2}:?\d{2}$/.test(raw)) {
    const parsed = val instanceof Date ? val : new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(parsed);
      const get = (type) => parts.find((p) => p.type === type)?.value || '';
      const dateIso = `${get('year')}-${get('month')}-${get('day')}`;
      return `${formatTanggalId(dateIso)}, ${get('hour')}:${get('minute')} WIB`;
    }
  }
  const str = raw.replace('T', ' ').slice(0, 19);
  const [datePart, timePart] = str.split(' ');
  return timePart ? `${formatTanggalId(datePart)}, ${timePart.slice(0, 5)} WIB` : formatTanggalId(datePart);
}

// FR-06 (#49): Warna & cetak tebal status konsisten untuk tabel dan lini masa
function getStatusStyle(status) {
  switch (status) {
    case 'Ditugaskan':
      return 'bg-blue-100 text-blue-800 border-blue-200';
    case 'Diterima':
      return 'bg-teal-100 text-teal-800 border-teal-200';
    case 'Dikerjakan':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'Selesai':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'Ditolak':
    case 'Dibatalkan':
      return 'bg-red-100 text-red-800 border-red-200';
    default:
      return 'bg-slate-100 text-slate-800 border-slate-200';
  }
}

function StatusBadge({ status }) {
  return (
    <span className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${getStatusStyle(status)}`}>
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

  const isTendik = user?.roleKey === 'tendik';
  const statusOptions = isTendik
    ? ['Semua', 'Ditugaskan', 'Diterima', 'Dikerjakan', 'Selesai', 'Ditolak']
    : ['Semua', 'Ditugaskan', 'Diterima', 'Dikerjakan', 'Selesai', 'Ditolak', 'Dibatalkan'];

  useEffect(() => {
    if (initialSelectedId) {
      setSelectedId(initialSelectedId);
    }
  }, [initialSelectedId]);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchRiwayatPenugasan(user?.id || 2, filterStatus);
      setList(data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [user, filterStatus]);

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
    fetchDetailRiwayatPenugasan(selectedId, user?.id)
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
  }, [selectedId, user?.id]);

  const filteredList = list.filter((item) => {
    if (isTendik && item.status === 'Dibatalkan') return false;
    const matchStatus = filterStatus === 'Semua' || item.status === filterStatus;
    const q = search.toLowerCase();
    const matchSearch =
      !q ||
      String(item.id_penugasan).includes(q) ||
      (item.deskripsi || '').toLowerCase().includes(q) ||
      (item.nama_penerima || '').toLowerCase().includes(q) ||
      (item.nama_pemberi || '').toLowerCase().includes(q) ||
      (item.pelaksana_aktif_nama || '').toLowerCase().includes(q);
    return matchStatus && matchSearch;
  });

  if (selectedId) {
    const task = detailData?.penugasan;
    const riwayat = detailData?.riwayat || [];
    const delegasi = detailData?.delegasi || [];
    const respons = detailData?.respons || [];
    const progressUpdates = detailData?.progress_updates || [];

    return (
      <main data-work-page className="flex-1 p-6 md:p-8 flex flex-col gap-6 max-w-7xl mx-auto w-full">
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
                <span className="text-xs font-bold text-slate-800">
                  Dibuat: {formatTanggalId(task.tgl_penugasan)}
                </span>
                <StatusBadge status={task.status} />
              </div>

              <div>
                <span className="text-[10.5px] font-bold text-slate-400 uppercase">Deskripsi</span>
                <p className="text-sm font-bold text-slate-900 mt-1 leading-relaxed">
                  {task.deskripsi}
                </p>
              </div>

              {task.attachment_url && (
                <div>
                  <AttachmentButton
                    assignmentId={task.id_penugasan}
                    userId={user?.id}
                    attachmentName={task.attachment_name}
                    labelPrefix="📎 Lihat / Unduh Lampiran:"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[#0F5132] text-xs font-bold hover:bg-emerald-100 cursor-pointer disabled:opacity-60"
                  />
                </div>
              )}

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
                {(detailData?.pelaksana_aktif?.nama_penerima || detailData?.pelaksana_aktif?.nama) &&
                  (detailData.pelaksana_aktif.nama_penerima || detailData.pelaksana_aktif.nama) !== task.nama_penerima && (
                    <div className="col-span-2 p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/70">
                      <span className="text-[10px] font-bold text-[#0F5132] uppercase">Pelaksana Aktif Saat Ini</span>
                      <div className="font-bold text-slate-900 mt-0.5">
                        {detailData.pelaksana_aktif.nama_penerima || detailData.pelaksana_aktif.nama}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {detailData.pelaksana_aktif.jabatan_penerima || detailData.pelaksana_aktif.jabatan}
                      </div>
                    </div>
                  )}
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Ditugaskan</span>
                  <div className="font-bold text-slate-800 mt-0.5">
                    {formatTanggalId(task.tgl_penugasan)}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Tenggat</span>
                  <div className="font-bold text-slate-800 mt-0.5">
                    {formatTanggalId(task.tenggat)}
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
                      <div className="text-[11px] font-bold text-slate-800 mt-1">
                        {formatDateTimeId(d.waktu)}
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
                        <span className={rsp.keputusan === 'Terima' ? 'text-[#0F5132]' : 'text-red-700'}>
                          {rsp.keputusan}
                        </span>
                      </div>
                      {rsp.alasan_penolakan && (
                        <div className="text-[11px] text-red-700 mt-0.5">{rsp.alasan_penolakan}</div>
                      )}
                      <div className="text-[11px] font-bold text-slate-800 mt-1">
                        {formatDateTimeId(rsp.tgl_respons)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Right Column: Rincian Aktivitas Progress + Vertical Timeline (#42, #47, #49) */}
            <div className="lg:col-span-2 flex flex-col gap-6">
              {progressUpdates.length > 0 && (
                <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-2xs">
                  <h2 className="text-sm font-bold text-slate-900 mb-3">
                    Rincian Aktivitas Progress ({progressUpdates.length})
                  </h2>
                  <div className="flex flex-col gap-2.5">
                    {progressUpdates.map((item) => (
                      <div
                        key={item.id_riwayat}
                        className="p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200/80 flex flex-col gap-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-[#0F5132] text-white text-[11px] font-bold">
                              {item.progress_value}%
                            </span>
                            <span className="text-xs font-bold text-slate-900">{item.actor_name}</span>
                            <span className="text-[11px] text-slate-500">({item.actor_jabatan})</span>
                          </div>
                          <span className="text-[11px] font-bold text-slate-800">
                            {formatDateTimeId(item.created_at)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">{item.notes}</p>
                        {item.bukti_url && (
                          <div className="mt-1.5">
                            <AttachmentButton
                              riwayatId={item.id_riwayat}
                              userId={user?.id}
                              attachmentName={item.bukti_nama}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-2xs">
                <h2 className="text-sm font-bold text-slate-900 mb-5">Lini Masa Perubahan</h2>

                <div className="relative pl-6 border-l-2 border-emerald-200 flex flex-col gap-4">
                  {riwayat.map((node, index) => (
                    <div key={node.id_riwayat || index} className="relative">
                      <span className="absolute -left-[31px] top-1.5 w-3.5 h-3.5 rounded-full bg-[#0F5132] ring-4 ring-emerald-50" />
                      <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200/80 flex flex-col gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900">
                            {node.nama_pengguna}{' '}
                            <span className="text-slate-500 font-normal">({node.nama_jabatan})</span>
                          </span>
                          {/* FR-06 (#47): Tanggal & waktu tebal kontras tinggi */}
                          <span className="text-xs font-bold text-slate-800">
                            {formatDateTimeId(node.waktu_perubahan)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {/* FR-06 (#49): Badge status berwarna dan cetak tebal */}
                          <span
                            className={`px-2.5 py-0.5 rounded-md border text-xs font-bold ${getStatusStyle(
                              node.status_baru
                            )}`}
                          >
                            {node.status_lama ? `${node.status_lama} – ${node.status_baru}` : node.status_baru}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-[#0F5132] font-bold">
                            {node.progres ?? 0}%
                          </span>
                        </div>

                        {node.catatan && (
                          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{node.catatan}</p>
                        )}
                        {node.bukti_url && (
                          <div className="mt-1">
                            <AttachmentButton
                              riwayatId={node.id_riwayat}
                              userId={user?.id}
                              attachmentName={node.bukti_nama}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    );
  }

  return (
    <main data-work-page className="flex-1 p-6 md:p-8 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
          Riwayat Penugasan
        </h1>
      </div>

      {/* FR-05 (#48): Filter Dropdown Status & Pencarian */}
      <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <label htmlFor="riwayat-status-filter" className="text-xs font-bold text-slate-600 whitespace-nowrap">
            Filter Status:
          </label>
          <select
            id="riwayat-status-filter"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="h-10 px-3.5 rounded-xl bg-slate-50/70 border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:bg-white focus:border-[#0F5132] cursor-pointer"
          >
            {statusOptions.map((st) => (
              <option key={st} value={st}>
                {st === 'Semua' ? 'Semua Status' : st}
              </option>
            ))}
          </select>
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari deskripsi, pemberi, atau pelaksana..."
          className="w-full sm:w-72 h-10 px-3.5 rounded-xl bg-slate-50/70 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-[#0F5132]"
        />
      </div>

      {/* FR-05 (#46): Format Tabel Terstruktur untuk Riwayat Penugasan */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Daftar riwayat penugasan">
          <table className="w-full text-left border-collapse max-sm:min-w-[600px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/70 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3.5 px-5">Tanggal Dibuat</th>
                <th className="py-3.5 px-4">Judul / Deskripsi Penugasan</th>
                <th className="py-3.5 px-4">Pemberi / Penerima</th>
                <th className="py-3.5 px-4">Tenggat Waktu</th>
                <th className="py-3.5 px-4">Progress</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Memuat riwayat penugasan...
                  </td>
                </tr>
              ) : filteredList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 font-medium">
                    Tidak ada riwayat penugasan dengan status tersebut.
                  </td>
                </tr>
              ) : (
                filteredList.map((item) => (
                  <tr key={item.id_penugasan} className="hover:bg-slate-50/70 transition-colors align-top">
                    <td className="py-4 px-5 whitespace-nowrap font-bold text-slate-800">
                      {formatTanggalId(item.tgl_penugasan)}
                    </td>

                    <td className="py-4 px-4 max-w-sm">
                      <div className="font-semibold text-slate-900 leading-relaxed">{item.deskripsi}</div>
                      {item.attachment_url && (
                        <div className="mt-1.5">
                          <AttachmentButton
                            assignmentId={item.id_penugasan}
                            userId={user?.id}
                            attachmentName={item.attachment_name}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[#0F5132] text-[10.5px] font-semibold hover:bg-emerald-100 cursor-pointer disabled:opacity-60"
                          />
                        </div>
                      )}
                    </td>

                    <td className="py-4 px-4">
                      <div className="text-[11px] text-slate-500">
                        Pemberi: <strong className="text-slate-800">{item.nama_pemberi}</strong>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Penerima: <strong className="text-slate-800">{item.nama_penerima}</strong>
                      </div>
                      {item.pelaksana_aktif_nama && item.pelaksana_aktif_nama !== item.nama_penerima && (
                        <div className="mt-1 inline-block px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[#0F5132] text-[10px] font-semibold">
                          Pelaksana Aktif: {item.pelaksana_aktif_nama}
                        </div>
                      )}
                    </td>

                    <td className="py-4 px-4 whitespace-nowrap font-semibold text-slate-800">
                      {formatTanggalId(item.tenggat)}
                    </td>

                    <td className="py-4 px-4 w-36">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[11px] font-bold text-slate-800">{item.persen_progres || 0}%</span>
                        <span className="text-[10px] text-slate-400">
                          {Number(item.jumlah_delegasi || 0)} delegasi
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0F5132]"
                          style={{ width: `${item.persen_progres || 0}%` }}
                        />
                      </div>
                    </td>

                    <td className="py-4 px-4 whitespace-nowrap">
                      <StatusBadge status={item.status} />
                    </td>

                    <td className="py-4 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedId(item.id_penugasan)}
                        className="px-3 py-1.5 rounded-lg bg-[#0F5132] text-white text-[11px] font-bold hover:bg-[#146c43] transition-colors cursor-pointer"
                      >
                        Lini Masa →
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}

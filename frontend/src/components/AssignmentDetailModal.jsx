import React, { useState, useEffect } from 'react';
import {
  fetchDetailRiwayatPenugasan,
} from '../services/penugasanApi';
import AttachmentButton from './AttachmentButton';
import { getPriorityMeta } from './priorityConfig';

const BULAN_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatTanggalId(val) {
  if (!val) return '-';
  const s = String(val).slice(0, 10);
  const parts = s.split('-');
  if (parts.length !== 3) return s;
  const [y, m, d] = parts;
  const monthLabel = BULAN_ID[Number(m) - 1] || m;
  return `${d} ${monthLabel} ${y}`;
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

function getTimelineStatusClass(statusBaru) {
  switch (statusBaru) {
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

export default function AssignmentDetailModal({
  isOpen,
  onClose,
  assignmentId,
  userId = null,
}) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen || !assignmentId) {
      setDetail(null);
      return;
    }
    let active = true;
    setLoading(true);
    fetchDetailRiwayatPenugasan(assignmentId, userId)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((err) => console.error(err))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, assignmentId, userId]);

  if (!isOpen) return null;

  const task = detail?.penugasan;
  const progressUpdates = detail?.progress_updates || [];
  const riwayat = detail?.riwayat || [];
  const pelaksanaAktif = detail?.pelaksana_aktif;

  return (
    <div className="work-modal fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 overflow-y-auto">
      <div className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-white shrink-0">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Detail Penugasan &amp; Rincian Progress
            </h2>
            {task && (
              <p className="text-[11px] text-slate-500 mt-0.5">
                Dibuat pada <strong className="text-slate-800">{formatTanggalId(task.tgl_penugasan)}</strong> · Tenggat{' '}
                <strong className="text-slate-800">{formatTanggalId(task.tenggat)}</strong>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex flex-col gap-5">
          {loading || !task ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Memuat rincian penugasan dan aktivitas progress...
            </div>
          ) : (
            <>
              {/* Ringkasan Umum */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${getTimelineStatusClass(task.status)}`}>
                      {task.status}
                    </span>
                    <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${getPriorityMeta(task.priority ?? task.prioritas).badgeClass}`}>
                      Prioritas: {getPriorityMeta(task.priority ?? task.prioritas).fullLabel}
                    </span>
                    {Boolean(task.is_bypass) && (
                      <span className="px-2.5 py-0.5 rounded-full border text-[11px] font-bold bg-amber-100 text-amber-900 border-amber-300">
                        ⚡ Bypass / Eskalasi
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-extrabold text-[#0F5132]">
                    Progres Saat Ini: {task.persen_progres || 0}%
                  </span>
                </div>

                <p className="text-sm font-bold text-slate-900 leading-relaxed">
                  {task.deskripsi}
                </p>

                {task.konsideran && (
                  <div className="p-3 rounded-lg bg-white border border-slate-200 text-xs">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Catatan Konsideran</span>
                    <p className="text-slate-700 mt-1 whitespace-pre-line leading-relaxed">{task.konsideran}</p>
                  </div>
                )}

                {Boolean(task.is_bypass) && task.bypass_reason && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs">
                    <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider">Alasan Bypass / Eskalasi (Kepala Kantor Berhalangan)</span>
                    <p className="text-amber-950 mt-1 leading-relaxed">{task.bypass_reason}</p>
                  </div>
                )}

                <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0F5132]"
                    style={{ width: `${task.persen_progres || 0}%` }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200/70 text-xs">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Pemberi Tugas</span>
                    <div className="font-bold text-slate-900 mt-0.5">{task.nama_pemberi}</div>
                    <div className="text-[11px] text-slate-500">{task.jabatan_pemberi}</div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Penerima Awal</span>
                    <div className="font-bold text-slate-900 mt-0.5">{task.nama_penerima}</div>
                    <div className="text-[11px] text-slate-500">{task.jabatan_penerima}</div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-[#0F5132] uppercase">Pelaksana Aktif</span>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {pelaksanaAktif?.nama_penerima || task.nama_penerima}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {pelaksanaAktif?.jabatan_penerima || task.jabatan_penerima}
                    </div>
                  </div>
                </div>

                {task.attachment_url && (
                  <div className="pt-2 border-t border-slate-200/70">
                    <AttachmentButton
                      assignmentId={task.id_penugasan}
                      userId={userId}
                      attachmentName={task.attachment_name}
                      labelPrefix="📎 Lihat / Unduh Lampiran:"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[#0F5132] text-xs font-bold hover:bg-emerald-100 cursor-pointer disabled:opacity-60"
                    />
                  </div>
                )}
              </div>

              {/* FR-04 (#42): Rincian Aktivitas Progress */}
              <div className="flex flex-col gap-2.5">
                <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                  Rincian Aktivitas Progress ({progressUpdates.length})
                </h3>
                {progressUpdates.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 text-center">
                    Belum ada laporan progress dari pelaksana.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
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
                            <span className="text-xs font-bold text-slate-900">
                              {item.actor_name}
                            </span>
                            <span className="text-[11px] text-slate-500">({item.actor_jabatan})</span>
                          </div>
                          <span className="text-[11px] font-bold text-slate-800">
                            {formatDateTimeId(item.created_at)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed mt-0.5">
                          {item.notes || 'Pembaruan progres pekerjaan.'}
                        </p>
                        {item.bukti_url && (
                          <div className="mt-1.5">
                            <AttachmentButton
                              riwayatId={item.id_riwayat}
                              userId={userId}
                              attachmentName={item.bukti_nama}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Lini Masa Delegasi & Status (#47 & #49) */}
              <div className="flex flex-col gap-2.5">
                <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                  Lini Masa Delegasi &amp; Perubahan Status
                </h3>
                <div className="relative pl-5 border-l-2 border-emerald-200 flex flex-col gap-3">
                  {riwayat.map((node, index) => (
                    <div key={node.id_riwayat || index} className="relative">
                      <span className="absolute -left-[25px] top-1.5 w-3 h-3 rounded-full bg-[#0F5132] ring-4 ring-emerald-50" />
                      <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 flex flex-col gap-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900">
                            {node.nama_pengguna}{' '}
                            <span className="text-slate-500 font-normal">({node.nama_jabatan})</span>
                          </span>
                          <span className="text-[11px] font-bold text-slate-800">
                            {formatDateTimeId(node.waktu_perubahan)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`px-2.5 py-0.5 rounded-md border text-[11px] font-bold ${getTimelineStatusClass(
                              node.status_baru
                            )}`}
                          >
                            {node.status_lama ? `${node.status_lama} – ${node.status_baru}` : node.status_baru}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-[#0F5132] text-[11px] font-bold">
                            {node.progres ?? 0}%
                          </span>
                        </div>
                        {node.catatan && (
                          <p className="text-xs text-slate-600 leading-relaxed">{node.catatan}</p>
                        )}
                        {node.bukti_url && (
                          <div className="mt-1">
                            <AttachmentButton
                              riwayatId={node.id_riwayat}
                              userId={userId}
                              attachmentName={node.bukti_nama}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-100 flex justify-end bg-slate-50/60 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#0F5132] text-white text-xs font-bold hover:bg-[#14532D] cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}

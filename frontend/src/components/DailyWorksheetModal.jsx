import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { API_BASE_URL } from '../services/apiConfig';
import { fetchDailyWorksheet, saveWorksheetItem, reviewDailyWorksheet } from '../services/logbookApi';
import { useNotification } from '../context/NotificationContext';

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];
const EXT_TO_MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' };
const MAX_BYTES = 5 * 1024 * 1024;

function formatDateLong(ymd) {
  if (!ymd) return '-';
  const d = new Date(`${ymd}T00:00:00`);
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

function StatusPill({ status }) {
  if (!status) {
    return (
      <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200">
        Belum Diisi
      </span>
    );
  }
  const map = {
    divalidasi: ['Tervalidasi', 'bg-emerald-50 text-[#0F5132] border-emerald-200'],
    perlu_revisi: ['Perlu Revisi', 'bg-rose-50 text-rose-700 border-rose-200'],
    dikembalikan: ['Ditolak', 'bg-rose-50 text-rose-700 border-rose-200'],
    diajukan: ['Menunggu Validasi', 'bg-amber-50 text-amber-700 border-amber-200'],
    direview: ['Direview', 'bg-sky-50 text-sky-700 border-sky-200'],
  };
  const [label, cls] = map[status] || ['Tersimpan', 'bg-slate-100 text-slate-600 border-slate-200'];
  return (
    <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${cls}`}>
      {label}
    </span>
  );
}

export default function DailyWorksheetModal({
  isOpen,
  initialDate,
  userId,
  targetUserId = null,
  readOnly = false,
  canValidate = false,
  onClose,
  onSaved,
}) {
  const [tanggal, setTanggal] = useState(initialDate || new Date().toISOString().slice(0, 10));
  const [worksheet, setWorksheet] = useState(null);
  const [loading, setLoading] = useState(false);
  const [drafts, setDrafts] = useState({});
  const [savingKey, setSavingKey] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [showRevisionForm, setShowRevisionForm] = useState(false);
  const [aspekRevisi, setAspekRevisi] = useState('');
  const [catatanRevisi, setCatatanRevisi] = useState('');
  const [tenggatRevisi, setTenggatRevisi] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().slice(0, 10);
  });
  const { showSuccess, showError, showWarning } = useNotification();
  const isViewerMode = Boolean(targetUserId) || readOnly;

  useEffect(() => {
    if (isOpen && initialDate) {
      setTanggal(initialDate);
    }
  }, [isOpen, initialDate]);

  const loadWorksheet = useCallback(async (targetDate) => {
    if (!userId || !targetDate) return;
    setLoading(true);
    setShowRevisionForm(false);
    try {
      const data = await fetchDailyWorksheet(userId, targetDate, targetUserId);
      setWorksheet(data);

      // Inisialisasi draft per baris (Tupoksi + Penugasan Tambahan)
      const nextDrafts = {};
      const entries = data.entries || [];

      for (const tp of data.tupoksiList || []) {
        const existing = entries.find((e) => Number(e.id_tupoksi) === Number(tp.id_tupoksi));
        nextDrafts[`tupoksi-${tp.id_tupoksi}`] = {
          idLogbook: existing?.id || null,
          kategori: 'Penugasan Tupoksi',
          idTupoksi: tp.id_tupoksi,
          judul: existing?.judul || tp.nama_tupoksi,
          uraian: existing?.uraian || tp.deskripsi || tp.nama_tupoksi,
          hasil: existing?.hasil || '',
          kuantitas: existing?.kuantitas ?? '',
          satuan: existing?.satuan || 'berkas',
          status: existing?.status || null,
          berkasId: existing?.berkasId || null,
          berkasNama: existing?.berkasNama || '',
          catatanRevisi: existing?.catatanRevisi || '',
          aspekRevisi: existing?.aspekRevisi || '',
          tenggatRevisi: existing?.tenggatRevisi || '',
          pendingFile: null,
        };
      }

      const seenPenugasanIds = new Set();
      for (const pg of data.penugasanList || []) {
        seenPenugasanIds.add(Number(pg.id_penugasan));
        const existing = entries.find((e) => Number(e.id_penugasan) === Number(pg.id_penugasan));
        nextDrafts[`penugasan-${pg.id_penugasan}`] = {
          idLogbook: existing?.id || null,
          kategori: 'Penugasan Tambahan',
          idPenugasan: pg.id_penugasan,
          sumberPenugasanTambahan: pg.deskripsi,
          judul: existing?.judul || pg.deskripsi,
          uraian: existing?.uraian || pg.deskripsi,
          hasil: existing?.hasil || (pg.status === 'Selesai' ? 'Penugasan diselesaikan (100%)' : ''),
          kuantitas: existing?.kuantitas ?? (pg.status === 'Selesai' ? 1 : ''),
          satuan: existing?.satuan || 'tugas',
          status: existing?.status || null,
          berkasId: existing?.berkasId || null,
          berkasNama: existing?.berkasNama || '',
          catatanRevisi: existing?.catatanRevisi || '',
          aspekRevisi: existing?.aspekRevisi || '',
          tenggatRevisi: existing?.tenggatRevisi || '',
          pendingFile: null,
          meta: pg,
        };
      }

      // Entri tambahan lain pada tanggal ini yang tidak terikat tupoksi/penugasan aktif di atas
      for (const entry of entries) {
        const isTupoksiMapped = entry.id_tupoksi && nextDrafts[`tupoksi-${entry.id_tupoksi}`];
        const isPenugasanMapped = entry.id_penugasan && seenPenugasanIds.has(Number(entry.id_penugasan));
        if (!isTupoksiMapped && !isPenugasanMapped) {
          nextDrafts[`entry-${entry.id}`] = {
            idLogbook: entry.id,
            kategori: entry.kategori || 'Penugasan Tambahan',
            idTupoksi: entry.id_tupoksi || null,
            idPenugasan: entry.id_penugasan || null,
            judul: entry.judul || entry.kategori,
            uraian: entry.uraian || '',
            hasil: entry.hasil || '',
            kuantitas: entry.kuantitas ?? '',
            satuan: entry.satuan || 'kegiatan',
            status: entry.status || null,
            berkasId: entry.berkasId || null,
            berkasNama: entry.berkasNama || '',
            catatanRevisi: entry.catatanRevisi || '',
            aspekRevisi: entry.aspekRevisi || '',
            tenggatRevisi: entry.tenggatRevisi || '',
            pendingFile: null,
          };
        }
      }

      setDrafts(nextDrafts);
    } catch (err) {
      showError(err.message || 'Gagal memuat worksheet harian.');
    } finally {
      setLoading(false);
    }
  }, [userId, targetUserId, showError]);

  useEffect(() => {
    if (isOpen) {
      loadWorksheet(tanggal);
    }
  }, [isOpen, tanggal, loadWorksheet]);

  if (!isOpen) return null;

  const updateField = (key, field, value) => {
    setDrafts((prev) => ({
      ...prev,
      [key]: { ...prev[key], [field]: value },
    }));
  };

  const handleFileSelect = (key, event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const rawMime = String(file.type || '').toLowerCase().trim();
    const ext = String(file.name || '').split('.').pop()?.toLowerCase() || '';
    const resolvedMime =
      rawMime === 'image/jpg'
        ? 'image/jpeg'
        : ALLOWED_TYPES.includes(rawMime)
          ? rawMime
          : EXT_TO_MIME[ext] || '';
    if (!resolvedMime) {
      showWarning('Berkas bukti harus berupa JPG, PNG, WEBP, atau PDF.');
      return;
    }
    if (file.size > MAX_BYTES) {
      showWarning('Ukuran berkas maksimal 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      updateField(key, 'pendingFile', {
        berkasNama: file.name,
        jenisBerkas: resolvedMime,
        berkasDataBase64: base64,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSaveRow = async (key) => {
    const row = drafts[key];
    if (!row) return;
    if (!row.uraian?.trim()) {
      showWarning('Uraian pelaksanaan kegiatan wajib diisi.');
      return;
    }
    setSavingKey(key);
    try {
      const payload = {
        idPengguna: userId,
        idLogbook: row.idLogbook || undefined,
        tglKegiatan: tanggal,
        kategori: row.kategori,
        idTupoksi: row.idTupoksi || undefined,
        idPenugasan: row.idPenugasan || undefined,
        sumberPenugasanTambahan: row.sumberPenugasanTambahan || undefined,
        judul: row.judul,
        uraian: row.uraian.trim(),
        hasil: row.hasil?.trim() || 'Terlaksana',
        kuantitas: row.kuantitas !== '' && row.kuantitas !== null ? Number(row.kuantitas) : null,
        satuanKuantitas: row.satuan?.trim() || null,
      };
      if (row.pendingFile) {
        payload.berkasNama = row.pendingFile.berkasNama;
        payload.jenisBerkas = row.pendingFile.jenisBerkas;
        payload.berkasDataBase64 = row.pendingFile.berkasDataBase64;
      }

      const res = await saveWorksheetItem(payload);
      showSuccess(res.message || 'Item worksheet harian berhasil disimpan.', {
        title: 'Worksheet Disimpan',
        autoClose: 1800,
      });
      await loadWorksheet(tanggal);
      if (onSaved) onSaved();
    } catch (err) {
      showError(err.message || 'Gagal menyimpan item worksheet.');
    } finally {
      setSavingKey('');
    }
  };

  const handleDailyReview = async (action) => {
    if (!canValidate || !targetUserId) return;
    if (action === 'revisi') {
      if (!aspekRevisi.trim()) {
        showWarning('Aspek revisi wajib diisi secara manual.');
        return;
      }
      if (catatanRevisi.trim().length < 5) {
        showWarning('Catatan revisi wajib diisi minimal 5 karakter.');
        return;
      }
      if (!tenggatRevisi) {
        showWarning('Tenggat waktu revisi wajib diisi.');
        return;
      }
    }
    setReviewing(true);
    try {
      const res = await reviewDailyWorksheet({
        idPengguna: targetUserId,
        tanggal,
        idSupervisor: userId,
        action,
        aspekRevisi: action === 'revisi' ? aspekRevisi.trim() : undefined,
        catatanRevisi: action === 'revisi' ? catatanRevisi.trim() : undefined,
        tenggatRevisi: action === 'revisi' ? tenggatRevisi : undefined,
      });
      setShowRevisionForm(false);
      setAspekRevisi('');
      setCatatanRevisi('');
      showSuccess(res.message || 'Worksheet harian berhasil diproses.', {
        title: action === 'revisi' ? 'Permintaan Revisi Terkirim' : 'Worksheet Tervalidasi',
      });
      await loadWorksheet(tanggal);
      if (onSaved) onSaved();
    } catch (err) {
      showError(err.message || 'Gagal memproses validasi worksheet harian.');
    } finally {
      setReviewing(false);
    }
  };

  const rowsList = Object.entries(drafts).filter(([, r]) => (!isViewerMode ? true : Boolean(r.idLogbook)));
  const tupoksiRows = rowsList.filter(([, r]) => r.kategori === 'Penugasan Tupoksi');
  const penugasanRows = rowsList.filter(([, r]) => r.kategori !== 'Penugasan Tupoksi');
  const approval = worksheet?.approvalInfo;
  const hasPendingForValidation = (worksheet?.entries || []).some((e) =>
    ['diajukan', 'direview', 'perlu_revisi'].includes(e.status)
  );
  const revisionAlerts = (worksheet?.entries || []).filter((e) => e.status === 'perlu_revisi' && e.catatanRevisi);

  const renderSection = (title, badgeText, badgeClass, items) => (
    <div className="mb-5">
      <div className="flex items-center justify-between mb-2.5">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0F5132]">{title}</h3>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeClass}`}>
            {items.length} {badgeText}
          </span>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center text-xs text-slate-400">
          Tidak ada item pada kategori ini untuk tanggal {tanggal}.
        </div>
      ) : (
        <div className="worksheet-items overflow-x-auto rounded-xl border border-emerald-200/70" tabIndex={0} role="region" aria-label={title}>
          <table role="table" aria-label={title} className="w-full text-left border-collapse min-w-[820px]">
            <thead role="rowgroup" className="bg-emerald-50/85 border-b border-emerald-200/80 text-[10.5px] font-bold text-[#0F5132] uppercase tracking-wider">
              <tr>
                <th className="py-2.5 px-3 w-[26%]">Nama Tugas / Uraian</th>
                <th className="py-2.5 px-3 w-[14%]">Kategori &amp; Status</th>
                <th className="py-2.5 px-3 w-[17%]">Kuantitas Capaian</th>
                <th className="py-2.5 px-3 w-[18%]">Hasil / Output</th>
                <th className="py-2.5 px-3 w-[15%]">Bukti Pendukung</th>
                <th className="py-2.5 px-3 w-[10%] text-right">Aksi</th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-slate-100 bg-white text-xs">
              {items.map(([key, row]) => {
                const isRejected = row.status === 'dikembalikan';
                const locked = isViewerMode || row.status === 'divalidasi' || isRejected;
                const isSaving = savingKey === key;
                const evidenceUrl =
                  row.idLogbook && row.berkasId
                    ? `${API_BASE_URL}/logbook/${row.idLogbook}/bukti/${row.berkasId}?viewerId=${encodeURIComponent(userId)}`
                    : null;

                return (
                  <tr key={key} role="row" className="align-top hover:bg-emerald-50/20">
                    <td role="cell" className="p-3">
                      <div className="font-bold text-slate-900 text-xs leading-snug mb-1.5">
                        {row.judul}
                      </div>
                      <textarea
                        aria-label={`Uraian ${row.judul}`}
                        rows={2}
                        disabled={locked}
                        value={row.uraian}
                        onChange={(e) => updateField(key, 'uraian', e.target.value)}
                        placeholder="Uraian pelaksanaan kegiatan..."
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-[11.5px] text-slate-800 focus:bg-white focus:border-[#0F5132] focus:outline-none disabled:opacity-65"
                      />
                    </td>

                    <td role="cell" className="p-3">
                      <div className="flex flex-col gap-1.5 items-start">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                            row.kategori === 'Penugasan Tupoksi'
                              ? 'bg-emerald-50 text-[#0F5132] border-emerald-200'
                              : 'bg-sky-50 text-sky-700 border-sky-200'
                          }`}
                        >
                          {row.kategori === 'Penugasan Tupoksi' ? 'Tupoksi Wajib' : 'Penugasan Tambahan'}
                        </span>
                        <StatusPill status={row.status} />
                        {row.idLogbook && !row.berkasId && !row.pendingFile && (
                          <span className="text-[10px] font-semibold text-amber-700">
                            Belum ada bukti
                          </span>
                        )}
                      </div>
                    </td>

                    <td role="cell" data-field="Kuantitas capaian" className="p-3">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          aria-label={`Kuantitas ${row.judul}`}
                          min={0}
                          disabled={locked}
                          value={row.kuantitas}
                          onChange={(e) => updateField(key, 'kuantitas', e.target.value)}
                          placeholder="0"
                          className="w-16 h-8.5 px-2 rounded-lg border border-slate-200 bg-slate-50/70 text-xs font-bold text-slate-900 text-center focus:bg-white focus:border-[#0F5132] focus:outline-none disabled:opacity-65"
                        />
                        <input
                          type="text"
                          aria-label={`Satuan ${row.judul}`}
                          disabled={locked}
                          value={row.satuan}
                          onChange={(e) => updateField(key, 'satuan', e.target.value)}
                          placeholder="surat / berkas"
                          maxLength={50}
                          className="flex-1 min-w-0 h-8.5 px-2 rounded-lg border border-slate-200 bg-slate-50/70 text-[11.5px] text-slate-800 focus:bg-white focus:border-[#0F5132] focus:outline-none disabled:opacity-65"
                        />
                      </div>
                    </td>

                    <td role="cell" data-field="Hasil kegiatan" className="p-3">
                      <textarea
                        aria-label={`Hasil ${row.judul}`}
                        rows={2}
                        disabled={locked}
                        value={row.hasil}
                        onChange={(e) => updateField(key, 'hasil', e.target.value)}
                        placeholder="Output / hasil kegiatan..."
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-[11.5px] text-slate-800 focus:bg-white focus:border-[#0F5132] focus:outline-none disabled:opacity-65"
                      />
                    </td>

                    <td role="cell" className="p-3">
                      <div className="flex flex-col gap-1.5">
                        {evidenceUrl && (
                          <a
                            href={evidenceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] font-semibold text-[#0F5132] hover:underline truncate"
                            title={row.berkasNama}
                          >
                            📎 {row.berkasNama || 'Lihat Bukti'}
                          </a>
                        )}
                        {row.pendingFile && (
                          <span className="text-[11px] font-semibold text-emerald-700 truncate">
                            ✓ {row.pendingFile.berkasNama}
                          </span>
                        )}
                        {!locked && (
                          <label className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50/60 hover:bg-emerald-100 text-[#0F5132] text-[11px] font-semibold cursor-pointer w-fit">
                            <span>{row.berkasId || row.pendingFile ? 'Ganti Bukti' : 'Unggah Bukti'}</span>
                            <input
                              type="file"
                              accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                              onChange={(e) => handleFileSelect(key, e)}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    </td>

                    <td role="cell" className="p-3 text-right">
                      {isViewerMode ? (
                        <StatusPill status={row.status} />
                      ) : isRejected ? (
                        <span className="inline-flex px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-700">
                          Ditolak
                        </span>
                      ) : locked ? (
                        <span className="text-[11px] font-bold text-[#0F5132]">Terkunci</span>
                      ) : (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveRow(key)}
                          className="px-3 py-1.5 rounded-lg bg-[#0F5132] hover:bg-[#146c43] text-white text-[11px] font-bold shadow-xs cursor-pointer disabled:opacity-60"
                        >
                          {isSaving
                            ? '...'
                            : row.status === 'perlu_revisi'
                              ? 'Kirim Ulang'
                              : row.idLogbook
                                ? 'Perbarui'
                                : 'Simpan'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return createPortal(
    <div
      className="work-modal fixed inset-0 z-[850] flex items-center justify-center bg-slate-900/55 p-3 sm:p-5 backdrop-blur-[3px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="daily-worksheet-title"
        className="w-full max-w-6xl max-h-[92dvh] rounded-2xl bg-white border border-emerald-200/80 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Top Header */}
        <div className="px-3 sm:px-6 py-3 sm:py-4 bg-gradient-to-r from-[#0b3f22] to-[#0F5132] text-white flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="daily-worksheet-title" className="text-base font-extrabold tracking-tight">Worksheet Logbook Harian</h2>
            <p className="text-[11.5px] text-emerald-100/90 mt-0.5">
              {formatDateLong(tanggal)}
              {worksheet?.user ? ` · ${worksheet.user.nama} (${worksheet.user.nama_jabatan})` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <input
              type="date"
              value={tanggal}
              onChange={(e) => setTanggal(e.target.value)}
              className="h-11 sm:h-9 px-3 rounded-xl bg-white/15 border border-white/25 text-white text-base sm:text-xs font-semibold focus:outline-none focus:bg-white/20"
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup worksheet"
              className="size-11 sm:size-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center font-bold cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-3 sm:p-6 overflow-y-auto max-sm:min-h-0 max-sm:overscroll-contain flex-1">
          {loading ? (
            <div className="py-12 text-center text-xs font-semibold text-slate-500">
              Memuat worksheet harian...
            </div>
          ) : (
            <>
              {/* Banner Catatan & Tenggat Revisi pada Worksheet Bawahan (#69) */}
              {revisionAlerts.length > 0 && (
                <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50/75 p-4">
                  <div className="text-xs font-extrabold text-rose-800 uppercase tracking-wider">
                    Catatan Revisi dari Atasan
                  </div>
                  <div className="mt-2 flex flex-col gap-1.5 text-xs text-rose-900">
                    {revisionAlerts.map((rev) => (
                      <div key={rev.id} className="rounded-lg bg-white/80 border border-rose-200/70 px-3 py-2">
                        <div className="font-bold">{rev.judul}</div>
                        {rev.aspekRevisi && (
                          <div className="text-[11px] text-rose-700 mt-0.5">
                            <strong>Aspek Revisi:</strong> {rev.aspekRevisi}
                          </div>
                        )}
                        <div className="text-[11.5px] text-slate-800 mt-0.5">{rev.catatanRevisi}</div>
                        {rev.tenggatRevisi && (
                          <div className="text-[11px] font-semibold text-rose-700 mt-1">
                            Tenggat Revisi: {formatDateLong(rev.tenggatRevisi)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Mode Info Banner untuk Atasan / Read-Only */}
              {isViewerMode && (
                <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-emerald-200/70 bg-emerald-50/45 px-4 py-2.5 text-xs">
                  <span className="font-semibold text-slate-700">
                    {canValidate
                      ? 'Mode Peninjauan Atasan Langsung — Anda dapat memvalidasi atau meminta revisi worksheet hari ini.'
                      : 'Mode Monitoring (Read-Only) — Hanya atasan langsung 1 tingkat di atasnya yang dapat memvalidasi.'}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border shrink-0 ${
                      canValidate
                        ? 'bg-emerald-100 text-[#0F5132] border-emerald-300'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {canValidate ? 'Dapat Validasi' : 'Read-Only'}
                  </span>
                </div>
              )}

              {renderSection(
                'Tupoksi Wajib Jabatan',
                'tupoksi',
                'bg-emerald-50 text-[#0F5132] border-emerald-200',
                tupoksiRows,
              )}

              {renderSection(
                'Penugasan Tambahan & Auto-Sync 100%',
                'penugasan',
                'bg-sky-50 text-sky-700 border-sky-200',
                penugasanRows,
              )}

              {/* Aksi Validasi / Revisi Per Hari khusus Atasan Langsung (#61 & #69) */}
              {isViewerMode && canValidate && hasPendingForValidation && (
                <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-900">Keputusan Validasi Worksheet Harian</div>
                      <div className="text-[11px] text-slate-500">
                        Setujui seluruh kegiatan tanggal {formatDateLong(tanggal)} atau kembalikan untuk revisi.
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={reviewing}
                        onClick={() => setShowRevisionForm((v) => !v)}
                        className="px-3.5 py-2 rounded-xl border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        {showRevisionForm ? 'Tutup Form Revisi' : 'Minta Revisi'}
                      </button>
                      <button
                        type="button"
                        disabled={reviewing}
                        onClick={() => handleDailyReview('validasi')}
                        className="px-4 py-2 rounded-xl bg-[#0F5132] hover:bg-[#146c43] text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
                      >
                        {reviewing ? 'Memproses...' : '✓ Validasi / Setujui Hari Ini'}
                      </button>
                    </div>
                  </div>

                  {showRevisionForm && (
                    <div className="mt-4 pt-4 border-t border-emerald-200/70 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          Aspek Revisi (Input Manual) <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={aspekRevisi}
                          onChange={(e) => setAspekRevisi(e.target.value)}
                          placeholder="Misal: Kelengkapan bukti, kesesuaian kuantitas..."
                          maxLength={255}
                          className="w-full h-9.5 px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#0F5132]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          Tenggat Waktu Revisi <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="date"
                          value={tenggatRevisi}
                          onChange={(e) => setTenggatRevisi(e.target.value)}
                          min={new Date().toISOString().slice(0, 10)}
                          className="w-full h-9.5 px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#0F5132]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          Catatan Revisi <span className="text-rose-600">*</span>
                        </label>
                        <textarea
                          rows={2}
                          value={catatanRevisi}
                          onChange={(e) => setCatatanRevisi(e.target.value)}
                          placeholder="Tuliskan arahan perbaikan yang perlu dilakukan bawahan..."
                          className="w-full p-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#0F5132]"
                        />
                      </div>
                      <div className="sm:col-span-2 flex justify-end">
                        <button
                          type="button"
                          disabled={reviewing}
                          onClick={() => handleDailyReview('revisi')}
                          className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                        >
                          {reviewing ? 'Mengirim...' : 'Kirim Permintaan Revisi'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Cap Persetujuan / Approval Stamp di bagian BAWAH worksheet (#70) */}
              <div className="mt-6 pt-5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="text-xs text-slate-500">
                  Total entri tersimpan hari ini:{' '}
                  <strong className="text-slate-900">{approval?.totalEntries || 0}</strong> · Tervalidasi:{' '}
                  <strong className="text-[#0F5132]">{approval?.validatedCount || 0}</strong>
                </div>

                <div
                  className={`rounded-xl border-2 px-4 py-3 min-w-[270px] ${
                    approval?.validatedCount > 0
                      ? 'border-[#0F5132]/40 bg-emerald-50/70'
                      : 'border-dashed border-slate-300 bg-slate-50/80'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        approval?.validatedCount > 0 ? 'bg-[#0F5132]' : 'bg-amber-400'
                      }`}
                    />
                    <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-700">
                      {approval?.allValidated
                        ? 'Disetujui & Tervalidasi Penuh'
                        : approval?.validatedCount > 0
                        ? 'Tervalidasi Sebagian'
                        : 'Menunggu Persetujuan Atasan'}
                    </span>
                  </div>
                  {approval?.validatorName ? (
                    <div className="mt-1.5 text-[11px] text-slate-700 leading-snug">
                      <div className="font-bold text-[#0F5132]">{approval.validatorName}</div>
                      <div className="text-slate-500">
                        {approval.validatorPosition || 'Atasan Langsung'} · {approval.validatedAt || '-'}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1 text-[11px] text-slate-500">
                      Cap persetujuan akan tampil di sini setelah atasan memvalidasi kegiatan.
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

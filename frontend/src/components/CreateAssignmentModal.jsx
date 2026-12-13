import React, { useState, useEffect, useMemo } from 'react';
import {
  filterAllowedTargets,
  getRoleDefinition,
} from './roleConfig';
import AssignmentRecommendation from './AssignmentRecommendation';
import { fetchCalonPenerima } from '../services/penugasanApi';
import { fetchKasiUnits } from '../services/hierarchyApi';
import { normalizePriorityKey, PRIORITY_OPTIONS } from './priorityConfig';

export default function CreateAssignmentModal({
  isOpen,
  onClose,
  onSubmit,
  subordinates = [],
  currentUser = null,
  editData = null,
}) {
  const [idPenerima, setIdPenerima] = useState('');
  const [prioritas, setPrioritas] = useState('normal');
  const [tenggat, setTenggat] = useState('');
  const [deskripsi, setDeskripsi] = useState('');
  const [konsideran, setKonsideran] = useState('');
  const [alasanPengalihan, setAlasanPengalihan] = useState('');
  const [isBypass, setIsBypass] = useState(false);
  const [bypassReason, setBypassReason] = useState('');
  const [kasiUnits, setKasiUnits] = useState([]);
  const [loadingKasi, setLoadingKasi] = useState(false);
  const [attachmentFile, setAttachmentFile] = useState(null);
  const [removeAttachment, setRemoveAttachment] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [rejectedUserIds, setRejectedUserIds] = useState([]);

  const userDef = useMemo(() => getRoleDefinition(currentUser), [currentUser]);
  const isKasi = userDef?.roleKey === 'kasi' || userDef?.code === 'LEVEL_4_KASI';
  const isWadek = userDef?.code === 'LEVEL_2_WAKIL_DEKAN';
  const filteredSubordinates = useMemo(() => {
    const base = currentUser ? filterAllowedTargets(currentUser, subordinates) : subordinates;
    if (!editData || rejectedUserIds.length === 0) return base;
    const blocked = new Set(rejectedUserIds.map(Number));
    return base.filter((sub) => !blocked.has(Number(sub.id_pengguna)));
  }, [currentUser, subordinates, editData, rejectedUserIds]);

  useEffect(() => {
    const needKasiList = (isWadek && isBypass) || Boolean(editData?.is_bypass);
    if (!isOpen || !needKasiList) return;
    let active = true;
    const actorId = currentUser?.id ?? currentUser?.id_pengguna;
    setLoadingKasi(true);
    fetchKasiUnits(actorId)
      .then((rows) => {
        if (active) setKasiUnits(rows || []);
      })
      .catch(() => {
        if (active) setKasiUnits([]);
      })
      .finally(() => {
        if (active) setLoadingKasi(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, isWadek, isBypass, editData?.is_bypass, currentUser]);

  useEffect(() => {
    let active = true;
    const actorId = currentUser?.id ?? currentUser?.id_pengguna;
    if (isOpen && editData?.id_penugasan && actorId) {
      fetchCalonPenerima(editData.id_penugasan, actorId)
        .then((res) => {
          if (active) setRejectedUserIds(res.rejected_user_ids || []);
        })
        .catch(() => {
          if (active) setRejectedUserIds([]);
        });
    } else {
      setRejectedUserIds([]);
    }
    return () => {
      active = false;
    };
  }, [isOpen, editData?.id_penugasan, currentUser]);

  useEffect(() => {
    setErrorMsg('');
    setIsBypass(false);
    setBypassReason('');
    setAlasanPengalihan('');
    if (editData) {
      const blocked = new Set(rejectedUserIds.map(Number));
      const initialReceiver = editData.id_penerima && !blocked.has(Number(editData.id_penerima))
        ? String(editData.id_penerima)
        : '';
      setIdPenerima(initialReceiver);
      setPrioritas(normalizePriorityKey(editData.priority ?? editData.prioritas));
      setTenggat(String(editData.tenggat_kalender ?? editData.tenggat ?? '').slice(0, 10));
      setDeskripsi(editData.deskripsi || '');
      setKonsideran(editData.konsideran || '');
    } else {
      setIdPenerima(filteredSubordinates[0] ? String(filteredSubordinates[0].id_pengguna) : '');
      setPrioritas('normal');
      setTenggat('');
      setDeskripsi('');
      setKonsideran('');
    }
    setAttachmentFile(null);
    setRemoveAttachment(false);
  }, [editData, filteredSubordinates, rejectedUserIds, isOpen]);

  const isEditMode = Boolean(editData);
  const isEditingBypass = isEditMode && Boolean(editData?.is_bypass);
  const filteredKasiUnits = useMemo(() => {
    if (!isEditingBypass || rejectedUserIds.length === 0) return kasiUnits;
    const blocked = new Set(rejectedUserIds.map(Number));
    return kasiUnits.filter((k) => !blocked.has(Number(k.id ?? k.id_pengguna)));
  }, [isEditingBypass, kasiUnits, rejectedUserIds]);

  if (!isOpen) return null;

  const activeTargetList =
    (isWadek && isBypass && !isEditMode) || isEditingBypass
      ? filteredKasiUnits
      : filteredSubordinates;
  const isAssigneeChanged =
    isEditMode && Boolean(idPenerima) && Number(idPenerima) !== Number(editData?.id_penerima);
  const requireTransferReason = isAssigneeChanged && editData?.status !== 'Ditolak';

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!idPenerima || !deskripsi.trim() || !tenggat) {
      setErrorMsg('Penerima penugasan, prioritas, tenggat waktu, dan deskripsi wajib diisi.');
      return;
    }
    if (isWadek && isBypass && !isEditMode && !bypassReason.trim()) {
      setErrorMsg('Alasan eskalasi / bypass wajib diisi saat mengirim langsung ke Kasi.');
      return;
    }
    if (requireTransferReason && !alasanPengalihan.trim()) {
      setErrorMsg('Alasan pengalihan pelaksana wajib diisi saat mengganti penerima penugasan.');
      return;
    }
    const todayWib = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    if (String(tenggat).slice(0, 10) < todayWib) {
      setErrorMsg('Tenggat waktu penugasan tidak boleh sebelum tanggal hari ini.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        id_penerima: Number(idPenerima),
        prioritas,
        priority: prioritas,
        tenggat,
        deskripsi: deskripsi.trim(),
        konsideran: konsideran.trim() || null,
        ...(isAssigneeChanged ? { alasan_pengalihan: alasanPengalihan.trim() } : {}),
        ...(isWadek && isBypass && !isEditMode
          ? { is_bypass: true, bypass_reason: bypassReason.trim() }
          : {}),
        ...(attachmentFile ? { attachment: attachmentFile } : {}),
        ...(isEditMode && removeAttachment && !attachmentFile ? { remove_attachment: true } : {}),
      });
      onClose();
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menyimpan penugasan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="work-modal fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 overflow-y-auto">
      <div className="bg-white w-full max-w-xl rounded-2xl shadow-2xl border border-gray-100 overflow-hidden my-auto">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-white">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {isEditMode ? `Ubah Penugasan #PN-${String(editData.id_penugasan).padStart(3, '0')}` : 'Buat Penugasan Baru'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="p-6 flex flex-col gap-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-[#FFDAD6]/60 border border-[#BA1A1A]/30 text-[#93000A] text-xs font-medium">
              {errorMsg}
            </div>
          )}

          {/* Dropdown Penerima Penugasan (Strict 1-Level Down) + Pintasan Rekomendasi SPK (UC-19) */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-[#0B1C30]">
                Penerima Penugasan (1 Level di Bawah) <span className="text-[#BA1A1A]">*</span>
              </label>
            </div>
            {userDef && (
              <div className="text-[11px] text-[#0F5132] bg-[#F0FDF4] border border-[#BBF7D0] px-2.5 py-1.5 rounded-lg flex items-center justify-between">
                <span>Target Diizinkan: <strong>{userDef.targetLabel}</strong></span>
                <span className="px-1.5 py-0.5 rounded bg-[#DCFCE7] text-[#14532D] text-[10px] font-bold">
                  Level {userDef.level} → Level {userDef.allowedTargetLevel}
                </span>
              </div>
            )}
            {/* FR-03 (Tahap 7B): Opsi Mode Bypass khusus Wakil Dekan I & II */}
            {!isEditMode && isWadek && (
              <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/70 space-y-2">
                <label className="flex items-center gap-2 text-xs font-bold text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isBypass}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setIsBypass(next);
                      setIdPenerima('');
                      if (!next) setBypassReason('');
                    }}
                    className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                  />
                  <span>⚡ Kirim Langsung ke Kasi (Kepala Kantor Berhalangan)</span>
                </label>
                {isBypass && (
                  <div className="space-y-1.5 pt-1">
                    <label className="block text-[11px] font-bold text-amber-900">
                      Alasan Eskalasi / Bypass <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={bypassReason}
                      onChange={(e) => setBypassReason(e.target.value)}
                      placeholder="Contoh: Kepala Kantor sedang dinas luar / cuti..."
                      className="w-full px-3 py-2 rounded-lg bg-white border border-amber-300 text-xs text-slate-900 focus:outline-none focus:border-amber-600"
                    />
                    <p className="text-[10.5px] text-amber-800">
                      Penugasan dikirim langsung ke Kasi terpilih dan jejak bypass dicatat di Lini Masa untuk audit (tanpa mengirim notifikasi ke jabatan yang sedang berhalangan/kosong).
                    </p>
                  </div>
                )}
              </div>
            )}

            <select
              value={idPenerima}
              onChange={(e) => setIdPenerima(e.target.value)}
              required
              disabled={activeTargetList.length === 0 || (isBypass && loadingKasi)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#F8FAFC] border border-gray-200 text-xs font-medium text-[#0B1C30] focus:outline-none focus:border-[#0F5132] disabled:opacity-60"
            >
              {isBypass && loadingKasi ? (
                <option value="">Memuat daftar Kasi aktif...</option>
              ) : activeTargetList.length === 0 ? (
                <option value="">
                  {isBypass
                    ? 'Belum ada data Kasi aktif'
                    : userDef?.code === 'LEVEL_1_DEKAN'
                      ? 'Belum ada data Wakil Dekan aktif'
                      : 'Belum ada data penerima tugas aktif'}
                </option>
              ) : (
                <>
                  <option value="">
                    {isBypass
                      ? '-- Pilih Kasi Aktif Tujuan Bypass --'
                      : '-- Pilih Bawahan Penerima Penugasan (1 Level di Bawah) --'}
                  </option>
                  {activeTargetList.map((sub) => {
                    const sid = sub.id_pengguna ?? sub.id;
                    const pos = sub.nama_jabatan ?? sub.jabatan;
                    return (
                      <option key={sid} value={sid}>
                        {sub.nama} — {pos}
                        {sub.tugas_aktif !== undefined ? ` (${sub.tugas_aktif} Tugas Aktif)` : ''}
                      </option>
                    );
                  })}
                </>
              )}
            </select>
            {filteredSubordinates.length === 0 && !isEditingBypass && (
              <p className="text-[11px] font-semibold text-[#BA1A1A]">
                {userDef?.code === 'LEVEL_1_DEKAN'
                  ? 'Belum ada data Wakil Dekan aktif di sistem. Penugasan belum dapat dibuat.'
                  : 'Belum ada data penerima tugas aktif pada satu level di bawah Anda.'}
              </p>
            )}

            {/* Pengalihan pelaksana terintegrasi dalam modal Ubah */}
            {requireTransferReason && (
              <div className="mt-1 p-3 rounded-xl border border-amber-200 bg-amber-50/75 space-y-1.5">
                <label className="block text-[11px] font-bold text-amber-900">
                  Alasan Pengalihan Pelaksana <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={alasanPengalihan}
                  onChange={(e) => setAlasanPengalihan(e.target.value)}
                  placeholder="Contoh: Salah pilih pelaksana / pelaksana sebelumnya sedang cuti..."
                  className="w-full px-3 py-2 rounded-lg bg-white border border-amber-300 text-xs text-slate-900 focus:outline-none focus:border-amber-600"
                />
                <p className="text-[10.5px] text-amber-800">
                  ID penugasan dan progres saat ini (<strong>{editData?.persen_progres || 0}%</strong>) tetap dipertahankan di Lini Masa. Pengalihan hanya ke bawahan langsung Anda.
                </p>
              </div>
            )}
          </div>

          {isKasi && (
            <AssignmentRecommendation
              key={JSON.stringify([currentUser.id ?? currentUser.id_pengguna, editData?.id_penugasan, prioritas, tenggat])}
              userId={currentUser.id ?? currentUser.id_pengguna}
              input={{
                prioritas,
                tenggat,
                ...(isEditMode ? { id_penugasan: editData.id_penugasan } : {}),
              }}
              candidates={filteredSubordinates}
              onSelect={setIdPenerima}
            />
          )}

          {/* Prioritas & Tenggat Waktu (DATE) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-[#0B1C30]">
                Tingkat Prioritas <span className="text-[#BA1A1A]">*</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                {PRIORITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPrioritas(opt.value)}
                    title={opt.label}
                    className={`py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      prioritas === opt.value
                        ? opt.value === 'mendesak'
                          ? 'bg-rose-100 border-rose-500 text-rose-800'
                          : opt.value === 'penting'
                          ? 'bg-amber-100 border-amber-500 text-amber-800'
                          : 'bg-sky-100 border-sky-500 text-sky-800'
                        : 'bg-[#F8FAFC] border-gray-200 text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-[#0B1C30]">
                Tenggat Waktu <span className="text-[#BA1A1A]">*</span>
              </label>
              <input
                type="date"
                required
                min={new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}
                value={tenggat}
                onChange={(e) => setTenggat(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg bg-[#F8FAFC] border border-gray-200 text-xs font-medium text-[#0B1C30] focus:outline-none focus:border-[#0F5132]"
              />
            </div>
          </div>

          {/* Deskripsi / Uraian Penugasan */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-[#0B1C30]">
              Deskripsi / Uraian Penugasan <span className="text-[#BA1A1A]">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={deskripsi}
              onChange={(e) => setDeskripsi(e.target.value)}
              placeholder="Tuliskan uraian penugasan secara jelas..."
              className="w-full p-3.5 rounded-lg bg-[#F8FAFC] border border-gray-200 text-xs text-[#0B1C30] focus:outline-none focus:border-[#0F5132]"
            />
          </div>

          {/* Unggah / Ganti File Pendukung (Opsional) untuk seluruh role pemberi tugas */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-[#0B1C30]">
              {isEditMode ? 'File Pendukung (Tambah / Ganti)' : 'Upload File Pendukung'}{' '}
              <span className="text-slate-400 font-normal">(Opsional)</span>
            </label>
            <div className="p-3 rounded-lg bg-[#F8FAFC] border border-dashed border-slate-300 flex flex-col gap-2">
              {isEditMode && editData?.attachment_name && !attachmentFile && !removeAttachment && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-sky-50 border border-sky-200 text-[11px] text-sky-900">
                  <span className="truncate font-semibold">
                    📎 Saat ini: {editData.attachment_name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRemoveAttachment(true)}
                    className="text-rose-700 font-bold hover:underline shrink-0 cursor-pointer"
                  >
                    Hapus Lampiran
                  </button>
                </div>
              )}
              {isEditMode && removeAttachment && !attachmentFile && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                  <span>Lampiran lama akan dihapus saat disimpan.</span>
                  <button
                    type="button"
                    onClick={() => setRemoveAttachment(false)}
                    className="text-[#0F5132] font-bold hover:underline shrink-0 cursor-pointer"
                  >
                    Batalkan
                  </button>
                </div>
              )}
              <input
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.webp"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  if (file && file.size > 5 * 1024 * 1024) {
                    setErrorMsg('Ukuran file lampiran maksimal 5 MB.');
                    e.target.value = '';
                    setAttachmentFile(null);
                    return;
                  }
                  setErrorMsg('');
                  setAttachmentFile(file);
                  if (file) setRemoveAttachment(false);
                }}
                className="text-xs text-slate-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-emerald-50 file:text-[#0F5132] hover:file:bg-emerald-100 cursor-pointer"
              />
              {attachmentFile ? (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] text-[#0F5132]">
                  <span className="truncate font-semibold">
                    📎 {attachmentFile.name} ({(attachmentFile.size / 1024).toFixed(0)} KB)
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachmentFile(null)}
                    className="text-rose-700 font-bold hover:underline shrink-0 cursor-pointer"
                  >
                    Hapus
                  </button>
                </div>
              ) : (
                <p className="text-[10.5px] text-slate-500">
                  Format didukung: PDF, DOC, DOCX, XLS, XLSX, JPG, PNG, WEBP (maks. 5 MB). Boleh dikosongkan.
                </p>
              )}
            </div>
          </div>

          {/* Tombol Batal & Tugaskan / Simpan Perubahan */}
          <div className="pt-3 border-t border-gray-100 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || filteredSubordinates.length === 0}
              className="px-5 py-2.5 rounded-lg bg-[#0F5132] text-white text-xs font-bold hover:bg-[#14532D] transition-colors shadow-xs cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {submitting ? 'Menyimpan...' : isEditMode ? 'Simpan Perubahan' : 'Tugaskan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

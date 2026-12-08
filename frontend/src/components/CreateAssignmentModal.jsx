import React, { useState, useEffect, useMemo } from 'react';
import {
  filterAllowedTargets,
  getRoleDefinition,
} from './roleConfig';

export default function CreateAssignmentModal({
  isOpen,
  onClose,
  onSubmit,
  subordinates = [],
  currentUser = null,
  editData = null,
  prefillData = null
}) {
  const [idPenerima, setIdPenerima] = useState('');
  const [prioritas, setPrioritas] = useState('Tinggi');
  const [tenggat, setTenggat] = useState('2026-11-30');
  const [deskripsi, setDeskripsi] = useState('');
  const [attachmentFile, setAttachmentFile] = useState(null);
  const [showSpkPanel, setShowSpkPanel] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const userDef = useMemo(() => getRoleDefinition(currentUser), [currentUser]);
  const isKasi = userDef?.roleKey === 'kasi' || userDef?.code === 'LEVEL_4_KASI';
  const filteredSubordinates = useMemo(
    () => (currentUser ? filterAllowedTargets(currentUser, subordinates) : subordinates),
    [currentUser, subordinates]
  );

  useEffect(() => {
    setErrorMsg('');
    if (editData) {
      setIdPenerima(String(editData.id_penerima || ''));
      setPrioritas(editData.prioritas || 'Sedang');
      setTenggat(editData.tenggat ? String(editData.tenggat).slice(0, 10) : '2026-11-30');
      setDeskripsi(editData.deskripsi || '');
    } else if (prefillData) {
      setIdPenerima(
        prefillData.id_penerima
          ? String(prefillData.id_penerima)
          : subordinates[0]
          ? String(subordinates[0].id_pengguna)
          : ''
      );
      setPrioritas(prefillData.prioritas || 'Sedang');
      setTenggat(prefillData.tenggat ? String(prefillData.tenggat).slice(0, 10) : '2026-11-30');
      setDeskripsi(prefillData.deskripsi || '');
    } else {
      setIdPenerima(filteredSubordinates[0] ? String(filteredSubordinates[0].id_pengguna) : '');
      setPrioritas('Tinggi');
      setTenggat('2026-11-30');
      setDeskripsi('');
    }
    setAttachmentFile(null);
  }, [editData, prefillData, filteredSubordinates, subordinates, isOpen]);

  if (!isOpen) return null;

  const isEditMode = Boolean(editData);

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!idPenerima || !deskripsi.trim() || !tenggat) {
      setErrorMsg('Penerima penugasan, prioritas, tenggat waktu, dan deskripsi wajib diisi.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        id_penerima: Number(idPenerima),
        prioritas,
        tenggat,
        deskripsi: deskripsi.trim(),
        ...(attachmentFile ? { attachment: attachmentFile } : {})
      });
      onClose();
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menyimpan penugasan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 overflow-y-auto">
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
              <button
                type="button"
                onClick={() => setShowSpkPanel(!showSpkPanel)}
                className="text-[11px] font-bold text-[#0F5132] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>✨ {showSpkPanel ? 'Tutup Rekomendasi SPK' : 'Lihat Rekomendasi Penerima Tugas (SPK)'}</span>
              </button>
            </div>
            {userDef && (
              <div className="text-[11px] text-[#0F5132] bg-[#F0FDF4] border border-[#BBF7D0] px-2.5 py-1.5 rounded-lg flex items-center justify-between">
                <span>Target Diizinkan: <strong>{userDef.targetLabel}</strong></span>
                <span className="px-1.5 py-0.5 rounded bg-[#DCFCE7] text-[#14532D] text-[10px] font-bold">
                  Level {userDef.level} → Level {userDef.allowedTargetLevel}
                </span>
              </div>
            )}
            <select
              value={idPenerima}
              onChange={(e) => setIdPenerima(e.target.value)}
              required
              disabled={filteredSubordinates.length === 0}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#F8FAFC] border border-gray-200 text-xs font-medium text-[#0B1C30] focus:outline-none focus:border-[#0F5132] disabled:opacity-60"
            >
              {filteredSubordinates.length === 0 ? (
                <option value="">
                  {userDef?.code === 'LEVEL_1_DEKAN'
                    ? 'Belum ada data Wakil Dekan aktif'
                    : 'Belum ada data penerima tugas aktif'}
                </option>
              ) : (
                <>
                  <option value="">-- Pilih Bawahan Penerima Penugasan (1 Level di Bawah) --</option>
                  {filteredSubordinates.map((sub) => (
                    <option key={sub.id_pengguna} value={sub.id_pengguna}>
                      {sub.nama} — {sub.nama_jabatan} ({sub.tugas_aktif} Tugas Aktif)
                    </option>
                  ))}
                </>
              )}
            </select>
            {filteredSubordinates.length === 0 && (
              <p className="text-[11px] font-semibold text-[#BA1A1A]">
                {userDef?.code === 'LEVEL_1_DEKAN'
                  ? 'Belum ada data Wakil Dekan aktif di sistem. Penugasan belum dapat dibuat.'
                  : 'Belum ada data penerima tugas aktif pada satu level di bawah Anda.'}
              </p>
            )}
          </div>

          {/* Panel Rekomendasi Penerima Tugas / SPK (UC-19) */}
          {showSpkPanel && (
            <div className="p-3.5 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#0F5132]">
                  Rekomendasi Penerima Tugas (SPK)
                </span>
                <span className="text-[10px] text-gray-500">Pilih kandidat</span>
              </div>
              <div className="grid grid-cols-1 gap-1.5 max-h-36 overflow-y-auto">
                {filteredSubordinates.map((sub, idx) => (
                  <button
                    key={sub.id_pengguna}
                    type="button"
                    onClick={() => {
                      setIdPenerima(String(sub.id_pengguna));
                      setShowSpkPanel(false);
                    }}
                    className={`p-2 rounded-lg border text-left flex items-center justify-between transition-colors cursor-pointer ${
                      String(idPenerima) === String(sub.id_pengguna)
                        ? 'bg-white border-[#0F5132]'
                        : 'bg-white/80 border-gray-200 hover:bg-white'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold text-[#0B1C30]">
                        {idx === 0 ? '⭐ ' : ''}{sub.nama}
                      </div>
                      <div className="text-[10px] text-gray-500">
                        {sub.nama_jabatan} • {sub.tugas_aktif} Tugas Aktif • {sub.tugas_selesai} Selesai
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-[#DCFCE7] text-[#14532D] text-[10px] font-bold">
                      Skor SPK: {sub.skor_spk}%
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Prioritas & Tenggat Waktu (DATE) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-[#0B1C30]">
                Prioritas <span className="text-[#BA1A1A]">*</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                {['Tinggi', 'Sedang', 'Rendah'].map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setPrioritas(level)}
                    className={`py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      prioritas === level
                        ? level === 'Tinggi'
                          ? 'bg-[#FFDAD6] border-[#BA1A1A] text-[#93000A]'
                          : level === 'Sedang'
                          ? 'bg-[#FFE088] border-[#B28900] text-[#574500]'
                          : 'bg-[#DCE9FF] border-[#0058B6] text-[#003F87]'
                        : 'bg-[#F8FAFC] border-gray-200 text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    {level}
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
              rows={4}
              required
              value={deskripsi}
              onChange={(e) => setDeskripsi(e.target.value)}
              placeholder="Tuliskan uraian penugasan secara jelas..."
              className="w-full p-3.5 rounded-lg bg-[#F8FAFC] border border-gray-200 text-xs text-[#0B1C30] focus:outline-none focus:border-[#0F5132]"
            />
          </div>

          {/* FR-02 (#82): Unggah File Lampiran Opsional khusus role Kasi saat buat penugasan baru */}
          {!isEditMode && isKasi && (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-[#0B1C30]">
                Lampiran File Pendukung <span className="text-slate-400 font-normal">(Opsional)</span>
              </label>
              <div className="p-3 rounded-lg bg-[#F8FAFC] border border-dashed border-slate-300 flex flex-col gap-2">
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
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
                    Format didukung: PDF, DOC, DOCX, XLS, XLSX, JPG, PNG (maks. 5 MB). Boleh dikosongkan.
                  </p>
                )}
              </div>
            </div>
          )}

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

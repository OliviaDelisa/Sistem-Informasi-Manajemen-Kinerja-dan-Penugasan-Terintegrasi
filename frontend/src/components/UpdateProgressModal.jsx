import { useState, useEffect, useRef } from 'react';

const ALLOWED_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];
const EXT_TO_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
const MAX_BYTES = 5 * 1024 * 1024;

function resolveProofMime(file) {
  const raw = String(file?.type || '').toLowerCase().trim();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_TYPES.includes(raw)) return raw;
  const ext = String(file?.name || '').split('.').pop()?.toLowerCase() || '';
  return EXT_TO_MIME[ext] || '';
}

export default function UpdateProgressModal({
  isOpen,
  onClose,
  assignment,
  onUpdateProgress
}) {
  const [persenProgres, setPersenProgres] = useState(50);
  const [status, setStatus] = useState('Dikerjakan');
  const [catatanProgres, setCatatanProgres] = useState('');
  const [proofFile, setProofFile] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (assignment) {
      setPersenProgres(Number(assignment.persen_progres || 0));
      setStatus(assignment.status === 'Selesai' ? 'Selesai' : 'Dikerjakan');
      setCatatanProgres(assignment.catatan_progres || '');
      setProofFile(null);
      setErrorMsg('');
    }
  }, [assignment, isOpen]);

  if (!isOpen || !assignment) return null;

  const minProgres = Number(assignment?.persen_progres || 0);
  const isCompleted = status === 'Selesai' || Number(persenProgres) === 100;

  const handleStatusChange = (newStatus) => {
    setStatus(newStatus);
    if (newStatus === 'Selesai') {
      setPersenProgres(100);
    } else if (Number(persenProgres) === 100) {
      setPersenProgres(Math.max(minProgres, Math.min(90, 99)));
    }
  };

  const handleRangeChange = (val) => {
    const clamped = Math.max(minProgres, Math.min(100, Number(val)));
    setPersenProgres(clamped);
    if (clamped === 100) setStatus('Selesai');
    else if (status === 'Selesai') setStatus('Dikerjakan');
  };

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const resolvedMime = resolveProofMime(file);
    if (!resolvedMime) {
      setErrorMsg('Berkas bukti harus berupa PDF, DOC, DOCX, JPG, PNG, atau WEBP.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setErrorMsg('Ukuran berkas bukti maksimal 5 MB.');
      return;
    }
    setErrorMsg('');
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setProofFile({
        berkasNama: file.name,
        jenisBerkas: resolvedMime,
        berkasDataBase64: base64,
        sizeLabel: `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    const finalStatus = isCompleted ? 'Selesai' : status;
    const finalProgres = finalStatus === 'Selesai' ? 100 : Number(persenProgres);
    if (finalProgres < minProgres) {
      setErrorMsg(`Progres tidak dapat diturunkan dari nilai sebelumnya (${minProgres}%).`);
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        persen_progres: finalProgres,
        catatan_progres: catatanProgres.trim(),
        status: finalStatus,
      };
      if (proofFile) {
        payload.berkasNama = proofFile.berkasNama;
        payload.jenisBerkas = proofFile.jenisBerkas;
        payload.berkasDataBase64 = proofFile.berkasDataBase64;
      }
      await onUpdateProgress(assignment.id_penugasan, payload);
      onClose();
    } catch (err) {
      setErrorMsg(err.message || 'Gagal memperbarui progres.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="work-modal fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 overflow-y-auto">
      <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-gray-100 overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-white">
          <h2 className="text-base font-bold text-slate-900">
            Perbarui Progres Penugasan
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-[#FFDAD6]/60 border border-[#BA1A1A]/30 text-[#93000A] text-xs font-medium">
              {errorMsg}
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-gray-200">
            <div className="text-[11px] font-bold text-[#0F5132]">
              #PN-{String(assignment.id_penugasan).padStart(3, '0')} • Pemberi: {assignment.nama_pemberi}
            </div>
            <div className="text-xs font-bold text-[#0B1C30] mt-0.5">{assignment.deskripsi}</div>
          </div>

          {/* Pilihan Status (Dikerjakan / Selesai) */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-[#0B1C30]">Status Pelaksanaan</label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleStatusChange('Dikerjakan')}
                className={`py-2.5 px-3 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                  !isCompleted
                    ? 'bg-[#DCE9FF] border-[#0058B6] text-[#003F87]'
                    : 'bg-[#F8FAFC] border-gray-200 text-gray-600'
                }`}
              >
                Dalam Pengerjaan
              </button>
              <button
                type="button"
                onClick={() => handleStatusChange('Selesai')}
                className={`py-2.5 px-3 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                  isCompleted
                    ? 'bg-emerald-50 border-[#0F5132] text-[#0F5132]'
                    : 'bg-[#F8FAFC] border-gray-200 text-gray-600'
                }`}
              >
                Tandai Selesai (100%)
              </button>
            </div>
          </div>

          {/* Input Persentase Progres (skala 0-100%, tidak bisa digeser mundur dari progres saat ini) */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-[#0B1C30]">
              <span>Persentase Progres</span>
              <span className="text-sm font-extrabold text-[#0F5132]">
                {isCompleted ? 100 : persenProgres}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={isCompleted ? 100 : Math.max(minProgres, persenProgres)}
              onChange={(e) => handleRangeChange(Number(e.target.value))}
              className="w-full accent-[#0F5132] cursor-pointer"
            />
          </div>

          {/* Catatan Progres */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-[#0B1C30]">
              Catatan Progres / Hasil Pekerjaan <span className="text-[#BA1A1A]">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={catatanProgres}
              onChange={(e) => setCatatanProgres(e.target.value)}
              placeholder="Tuliskan perkembangan atau hasil penyelesaian pekerjaan..."
              className="w-full p-3.5 rounded-lg bg-[#F8FAFC] border border-gray-200 text-xs text-[#0B1C30] focus:outline-none focus:border-[#0F5132]"
            />
          </div>

          {/* Upload Bukti Progres Opsional (Surat / Foto) — berlaku di seluruh persentase progres */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#0F5132]">
                  Bukti Progres — Surat / Foto (Opsional)
                </div>
                <div className="text-[11px] text-slate-600">
                  {isCompleted
                    ? 'Penugasan 100% akan otomatis masuk ke Logbook Kegiatan hari ini. Anda dapat melampirkan surat/dokumen atau foto sebagai bukti.'
                    : 'Anda dapat melampirkan surat, dokumen, atau foto pendukung progres pekerjaan ini (opsional).'}
                </div>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11.5px] font-medium text-slate-700 truncate">
                {proofFile ? `${proofFile.berkasNama} (${proofFile.sizeLabel})` : 'Belum ada berkas dipilih (PDF, DOC, DOCX, JPG, PNG maks. 5 MB)'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {proofFile && (
                  <button
                    type="button"
                    onClick={() => {
                      setProofFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white text-[11px] font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    Hapus
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-[#0F5132] hover:bg-[#146c43] text-white text-[11px] font-semibold cursor-pointer"
                >
                  {proofFile ? 'Ganti File' : 'Pilih Bukti'}
                </button>
              </div>
            </div>
          </div>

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
              disabled={submitting}
              className="px-5 py-2.5 rounded-lg bg-[#0F5132] text-white text-xs font-bold hover:bg-[#14532D] transition-colors shadow-xs cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Menyimpan...' : isCompleted ? 'Selesaikan & Catat ke Logbook' : 'Simpan Progres'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

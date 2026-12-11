import React, { useState } from 'react';

/**
 * FR-04 (Tahap 7C): Modal Penolakan Logbook (Biasa vs Kesalahan Fatal -> Otomatis Masuk Catatan Disiplin #74)
 */
export default function LogbookFatalRejectModal({
  isOpen,
  onClose,
  logbookTitle = '',
  ownerName = '',
  onSubmit,
}) {
  const [reason, setReason] = useState('');
  const [isFatalError, setIsFatalError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg('');
    if (!reason.trim()) {
      setErrorMsg('Alasan penolakan wajib diisi.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        action: 'reject',
        reason: reason.trim(),
        is_fatal_error: isFatalError,
      });
      setReason('');
      setIsFatalError(false);
      onClose();
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menolak logbook.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="work-modal fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4">
      <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 bg-rose-50/70 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-rose-900">Tolak Laporan Logbook</h3>
            <p className="text-[11px] text-rose-700 mt-0.5 truncate max-w-[300px]">
              {ownerName ? `${ownerName} — ` : ''}{logbookTitle || 'Entri Logbook'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1.5">
              Alasan Penolakan <span className="text-rose-600">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={submitting}
              placeholder="Jelaskan alasan penolakan laporan logbook..."
              className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-rose-500"
            />
          </div>

          <div className={`p-3 rounded-xl border transition-colors ${isFatalError ? 'bg-rose-900/5 border-rose-400' : 'bg-slate-50 border-slate-200'}`}>
            <label className="flex items-start gap-2.5 text-xs font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={isFatalError}
                onChange={(e) => setIsFatalError(e.target.checked)}
                disabled={submitting}
                className="mt-0.5 rounded border-rose-400 text-rose-700 focus:ring-rose-500"
              />
              <span>
                Tandai sebagai Kesalahan Fatal (Catat otomatis ke Catatan Disiplin)
              </span>
            </label>
            <p className="text-[11px] text-rose-800 mt-1.5 pl-6 leading-relaxed">
              Peringatan: Jika dicentang (misal manipulasi bukti / laporan fiktif), pelanggaran akan langsung diteruskan dan tercatat permanen di halaman <strong>Catatan Disiplin</strong> pimpinan fakultas.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || !reason.trim()}
              className={`px-4 py-2 rounded-lg text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${
                isFatalError ? 'bg-rose-900 hover:bg-rose-950' : 'bg-rose-600 hover:bg-rose-700'
              }`}
            >
              {submitting
                ? 'Memproses...'
                : isFatalError
                  ? 'Tolak & Catat Pelanggaran Fatal'
                  : 'Tolak Logbook'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

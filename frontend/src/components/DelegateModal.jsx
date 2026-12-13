import React, { useState, useEffect, useMemo } from 'react';
import {
  canUserDelegate,
  filterAllowedTargets,
  getRoleDefinition,
} from './roleConfig';
import { fetchCalonPenerima } from '../services/penugasanApi';
import AssignmentRecommendation from './AssignmentRecommendation';

export default function DelegateModal({
  isOpen,
  onClose,
  assignment,
  subordinates = [],
  currentUser = null,
  onDelegate
}) {
  const assignmentDeadline = String(assignment?.tenggat_kalender ?? assignment?.tenggat ?? '').slice(0, 10);
  const [idPenerimaDelegasi, setIdPenerimaDelegasi] = useState('');
  const [tenggat, setTenggat] = useState(assignmentDeadline);
  const [alasanDelegasi, setAlasanDelegasi] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [candidates, setCandidates] = useState(null);
  const [rejectedIds, setRejectedIds] = useState([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);

  const userDef = useMemo(() => getRoleDefinition(currentUser), [currentUser]);
  const isKasi = userDef?.roleKey === 'kasi';
  const userId = currentUser?.id ?? currentUser?.id_pengguna;
  const isDelegationAllowed = currentUser ? canUserDelegate(currentUser) : true;
  const fallbackSubordinates = useMemo(
    () => (currentUser ? filterAllowedTargets(currentUser, subordinates) : subordinates),
    [currentUser, subordinates]
  );

  // FR-04 (#89): Ambil daftar calon penerima yang sudah difilter dari pengguna yang pernah menolak
  useEffect(() => {
    let active = true;
    if (!isOpen || !assignment?.id_penugasan || !userId) {
      setCandidates(null);
      setRejectedIds([]);
      setLoadingCandidates(false);
      return;
    }

    setCandidates(null);
    setRejectedIds([]);
    setLoadingCandidates(true);
    fetchCalonPenerima(assignment.id_penugasan, userId)
      .then((res) => {
        if (!active) return;
        const list = currentUser ? filterAllowedTargets(currentUser, res.data || []) : (res.data || []);
        setCandidates(list);
        setRejectedIds(res.rejected_user_ids || []);
      })
      .catch(() => {
        if (!active) return;
        setCandidates(null);
        setRejectedIds([]);
      })
      .finally(() => {
        if (active) setLoadingCandidates(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, assignment?.id_penugasan, currentUser, userId]);

  const availableSubordinates = candidates !== null ? candidates : fallbackSubordinates;

  useEffect(() => {
    setErrorMsg('');
    setIdPenerimaDelegasi('');
    setTenggat(assignmentDeadline);
    setAlasanDelegasi('');
  }, [assignment, assignmentDeadline, isOpen]);

  useEffect(() => {
    setIdPenerimaDelegasi((selected) => {
      const stillAvailable = availableSubordinates.some((subordinate) => String(subordinate.id_pengguna) === selected);
      return stillAvailable ? selected : String(availableSubordinates[0]?.id_pengguna ?? '');
    });
  }, [assignment, availableSubordinates, isOpen]);

  if (!isOpen || !assignment) return null;

  const isNoCandidates = !loadingCandidates && availableSubordinates.length === 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!isDelegationAllowed) {
      setErrorMsg('Anda berada pada Level 5 (Staff / Tendik) sebagai pelaksana akhir dan tidak memiliki hak akses untuk mendelegasikan tugas.');
      return;
    }
    if (isNoCandidates) {
      setErrorMsg('Tidak ada bawahan lain yang tersedia untuk didelegasikan.');
      return;
    }
    if (!idPenerimaDelegasi || !alasanDelegasi.trim() || !tenggat) {
      setErrorMsg('Penerima delegasi, tenggat selesai bawahan, dan alasan delegasi wajib diisi.');
      return;
    }
    const todayWib = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    if (String(tenggat).slice(0, 10) < todayWib) {
      setErrorMsg('Tenggat waktu pendelegasian tidak boleh sebelum tanggal hari ini.');
      return;
    }
    setSubmitting(true);
    try {
      await onDelegate(assignment.id_penugasan, {
        id_penerima_delegasi: Number(idPenerimaDelegasi),
        tenggat,
        alasan_delegasi: alasanDelegasi.trim()
      });
      onClose();
    } catch (err) {
      setErrorMsg(err.message || 'Gagal mendelegasikan penugasan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="work-modal fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 overflow-y-auto">
      <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-gray-100 overflow-hidden my-auto">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-white">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Delegasikan Penugasan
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

        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-[#FFDAD6]/60 border border-[#BA1A1A]/30 text-[#93000A] text-xs font-medium">
              {errorMsg}
            </div>
          )}

          {/* Info Ringkas Tugas Asal */}
          <div className="p-4 rounded-xl bg-[#F8FAFC] border border-gray-200 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#0F5132]">
              <span>ID Penugasan Asal: #PN-{String(assignment.id_penugasan).padStart(3, '0')}</span>
              <span className="px-2 py-0.5 rounded bg-[#FFE088] text-[#574500] text-[10px]">
                Prioritas {assignment.prioritas}
              </span>
            </div>
            <div className="text-xs font-bold text-[#0B1C30] leading-relaxed">
              {assignment.deskripsi}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-gray-600 mt-1">
              <span>
                <strong>Pemberi Asal:</strong> {assignment.nama_pemberi} ({assignment.jabatan_pemberi})
              </span>
              <span>
                <strong>Tenggat Asli:</strong> {assignmentDeadline || '-'}
              </span>
            </div>
          </div>

          {/* Dropdown Pilih Bawahan Penerima Delegasi (Strict 1-Level Down) */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-[#0B1C30]">
                Pilih Bawahan Penerima Delegasi (1 Level di Bawah) <span className="text-[#BA1A1A]">*</span>
              </label>
              {userDef && (
                <span className="px-2 py-0.5 rounded bg-[#DCFCE7] text-[#0F5132] text-[10px] font-bold">
                  Level {userDef.level} → Level {userDef.allowedTargetLevel}
                </span>
              )}
            </div>
            {userDef && (
              <div className="text-[11px] text-[#0F5132] bg-[#F0FDF4] border border-[#BBF7D0] px-2.5 py-1.5 rounded-lg">
                Target Diizinkan: <strong>{userDef.targetLabel}</strong>
              </div>
            )}
            <select
              value={idPenerimaDelegasi}
              onChange={(e) => setIdPenerimaDelegasi(e.target.value)}
              required
              disabled={!isDelegationAllowed || loadingCandidates || isNoCandidates}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#F8FAFC] border border-gray-200 text-xs font-medium text-[#0B1C30] focus:outline-none focus:border-[#0F5132] disabled:opacity-60"
            >
              {loadingCandidates ? (
                <option value="">Memuat daftar calon penerima...</option>
              ) : isNoCandidates ? (
                <option value="">Tidak ada bawahan lain yang tersedia untuk didelegasikan</option>
              ) : (
                <>
                  <option value="">-- Pilih Bawahan (Tepat 1 Level di Bawah) --</option>
                  {availableSubordinates.map((sub) => (
                    <option key={sub.id_pengguna} value={sub.id_pengguna}>
                      {sub.nama} — {sub.nama_jabatan} ({sub.tugas_aktif} Tugas Aktif)
                    </option>
                  ))}
                </>
              )}
            </select>
            {isNoCandidates && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
                Tidak ada bawahan lain yang tersedia untuk didelegasikan.
                {rejectedIds.length > 0
                  ? ' Seluruh bawahan yang memenuhi syarat sebelumnya telah menolak penugasan ini.'
                  : ''}
              </div>
            )}
            {!isNoCandidates && rejectedIds.length > 0 && (
              <div className="text-[10.5px] text-slate-500">
                * {rejectedIds.length} bawahan yang sebelumnya menolak tugas ini otomatis disembunyikan.
              </div>
            )}
          </div>

          {isKasi && isDelegationAllowed && (
            <AssignmentRecommendation
              key={JSON.stringify([userId, assignment.id_penugasan, tenggat])}
              userId={userId}
              input={{ id_penugasan_delegasi: assignment.id_penugasan, tenggat }}
              candidates={availableSubordinates}
              disabled={loadingCandidates}
              onSelect={setIdPenerimaDelegasi}
            />
          )}

          {/* Input Tenggat Selesai Bawahan (DATE) */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-[#0B1C30]">
              Tenggat Selesai Bawahan <span className="text-[#BA1A1A]">*</span>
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

          {/* Textarea Wajib Alasan Delegasi / Instruksi */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-[#0B1C30]">
              Alasan Delegasi / Instruksi <span className="text-[#BA1A1A]">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={alasanDelegasi}
              onChange={(e) => setAlasanDelegasi(e.target.value)}
              placeholder="Tuliskan alasan pendelegasian atau instruksi kerja untuk bawahan..."
              className="w-full p-3 rounded-lg bg-[#F8FAFC] border border-gray-200 text-xs text-[#0B1C30] focus:outline-none focus:border-[#0F5132]"
            />
          </div>

          {/* Tombol Batal dan Kirim Delegasi */}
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
              disabled={submitting || loadingCandidates || !isDelegationAllowed || isNoCandidates}
              className="px-5 py-2.5 rounded-lg bg-[#0F5132] text-white text-xs font-bold hover:bg-[#14532D] transition-colors shadow-xs cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {submitting ? 'Mengirim...' : 'Kirim Delegasi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

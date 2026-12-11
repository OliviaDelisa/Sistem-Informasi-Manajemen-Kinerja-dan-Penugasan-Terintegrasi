import React, { useEffect, useMemo, useState } from 'react'
import { fetchCalonPenerima } from '../services/penugasanApi'
import { fetchKasiUnits } from '../services/hierarchyApi'
import { filterAllowedTargets, getRoleDefinition } from './roleConfig'
import TendikCascadeSelect from './TendikCascadeSelect'

/**
 * FR-04 (Tahap 7B): Modal Alihkan / Ganti Pelaksana (Salah Pilih & Alih Tugas Tengah Jalan)
 * - Mengecualikan pelaksana saat ini & seluruh penolak sebelumnya (#89)
 * - Mempertahankan ID penugasan & progres saat ini di Lini Masa
 * - Memanfaatkan TendikCascadeSelect (Tahap 7A) apabila pelaksana adalah Tendik
 */
export default function ReassignModal({
  isOpen,
  onClose,
  task = null,
  currentUser = null,
  subordinates = [],
  onSubmit,
}) {
  const [newAssigneeId, setNewAssigneeId] = useState('')
  const [reason, setReason] = useState('')
  const [rejectedIds, setRejectedIds] = useState([])
  const [kasiOptions, setKasiOptions] = useState([])
  const [loadingCandidates, setLoadingCandidates] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const userDef = useMemo(() => getRoleDefinition(currentUser), [currentUser])
  const isKasiActor = userDef?.code === 'LEVEL_4_KASI' || userDef?.roleKey === 'kasi'
  const actorId = currentUser?.id ?? currentUser?.id_pengguna

  useEffect(() => {
    if (!isOpen || !task?.id_penugasan || !actorId) return
    let active = true
    setNewAssigneeId('')
    setReason('')
    setErrorMsg('')
    setLoadingCandidates(true)

    const tasksToRun = [
      fetchCalonPenerima(task.id_penugasan, actorId)
        .then((res) => {
          if (active) setRejectedIds(res.rejected_user_ids || [])
        })
        .catch(() => {
          if (active) setRejectedIds([])
        }),
    ]

    if (task.is_bypass) {
      tasksToRun.push(
        fetchKasiUnits(actorId)
          .then((rows) => {
            if (active) setKasiOptions(rows || [])
          })
          .catch(() => {
            if (active) setKasiOptions([])
          })
      )
    }

    Promise.all(tasksToRun).finally(() => {
      if (active) setLoadingCandidates(false)
    })

    return () => {
      active = false
    }
  }, [isOpen, task?.id_penugasan, task?.is_bypass, actorId])

  const excludedIds = useMemo(() => {
    const ids = new Set(rejectedIds.map(Number))
    if (task?.id_penerima) ids.add(Number(task.id_penerima))
    return [...ids]
  }, [rejectedIds, task?.id_penerima])

  const filteredCandidates = useMemo(() => {
    const excluded = new Set(excludedIds)
    if (task?.is_bypass) {
      return kasiOptions.filter((k) => !excluded.has(Number(k.id)))
    }
    const allowed = currentUser ? filterAllowedTargets(currentUser, subordinates) : subordinates
    return allowed.filter((s) => !excluded.has(Number(s.id_pengguna)))
  }, [task?.is_bypass, kasiOptions, currentUser, subordinates, excludedIds])

  if (!isOpen || !task) return null

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (submitting) return
    setErrorMsg('')
    if (!newAssigneeId) {
      setErrorMsg('Pilih pelaksana pengganti terlebih dahulu.')
      return
    }
    if (!reason.trim()) {
      setErrorMsg('Alasan pengalihan tugas wajib diisi.')
      return
    }
    setSubmitting(true)
    try {
      await onSubmit(task.id_penugasan, {
        new_assignee_id: Number(newAssigneeId),
        reason: reason.trim(),
      })
      onClose()
    } catch (err) {
      setErrorMsg(err.message || 'Gagal mengalihkan pelaksana tugas.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="work-modal fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 overflow-y-auto">
      <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-amber-50/70">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Alihkan / Ganti Pelaksana #PN-{String(task.id_penugasan).padStart(3, '0')}
            </h2>
            <p className="text-[11px] text-amber-800 mt-0.5">
              ID penugasan &amp; progres saat ini ({task.persen_progres || 0}%) tetap dipertahankan di Lini Masa.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
              {errorMsg}
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
            <div className="font-bold text-slate-900">{task.deskripsi}</div>
            <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
              <span>Pelaksana Saat Ini: <strong className="text-slate-900">{task.nama_penerima}</strong></span>
              <span>Status: <strong className="text-slate-900">{task.status}</strong></span>
              <span>Progres: <strong className="text-[#0F5132]">{task.persen_progres || 0}%</strong></span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-slate-800">
              Pelaksana Pengganti <span className="text-rose-600">*</span>
            </label>
            {isKasiActor && !task.is_bypass ? (
              <TendikCascadeSelect
                userId={actorId}
                selectedUserId={newAssigneeId}
                excludeIds={excludedIds}
                defaultCategory="tendik"
                showCategorySelector={true}
                onChange={({ userId: nextId }) => setNewAssigneeId(nextId || '')}
              />
            ) : (
              <select
                value={newAssigneeId}
                onChange={(e) => setNewAssigneeId(e.target.value)}
                disabled={loadingCandidates || filteredCandidates.length === 0 || submitting}
                required
                className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-900 focus:outline-none focus:border-[#0F5132] disabled:opacity-60"
              >
                {loadingCandidates ? (
                  <option value="">Memuat calon pelaksana pengganti...</option>
                ) : filteredCandidates.length === 0 ? (
                  <option value="">Tidak ada pelaksana pengganti yang tersedia</option>
                ) : (
                  <>
                    <option value="">-- Pilih Pelaksana Pengganti --</option>
                    {filteredCandidates.map((c) => {
                      const cid = c.id_pengguna ?? c.id
                      const pos = c.nama_jabatan ?? c.jabatan
                      return (
                        <option key={cid} value={cid}>
                          {c.nama} — {pos}
                        </option>
                      )
                    })}
                  </>
                )}
              </select>
            )}
            {rejectedIds.length > 0 && (
              <p className="text-[11px] text-amber-700">
                Pegawai yang sebelumnya menolak tugas ini otomatis dikecualikan.
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-slate-800">
              Alasan Pengalihan Tugas <span className="text-rose-600">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={submitting}
              placeholder="Contoh: Salah pilih penerima delegasi / Pelaksana awal sedang dinas luar sehingga dialihkan pada progres 20%..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#0F5132]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || !newAssigneeId || !reason.trim()}
              className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? 'Mengalihkan...' : 'Konfirmasi Alihkan Pelaksana'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

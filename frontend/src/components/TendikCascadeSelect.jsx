import React, { useEffect, useMemo, useState } from 'react'
import { fetchKasiUnits, fetchStaffByKasi } from '../services/hierarchyApi'

const baseSelectClass =
  'w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-xs text-gray-800 focus:outline-none focus:border-[#0F5132] disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed'

/**
 * FR-03 (Tahap 7A): Cascading Dropdown 3 Tingkat untuk Pemilihan Tendik
 * Langkah 1: Kategori Pegawai (Tendik vs Non-Tendik / Struktural & Dosen)
 * Langkah 2: Unit / Kasi Aktif (dinamis dari GET /api/users/kasi-units)
 * Langkah 3: Staf Bawahan Kasi Terpilih (dinamis dari GET /api/users/kasi/:kasiId/staff)
 */
export default function TendikCascadeSelect({
  userId,
  selectedUserId = '',
  onChange,
  excludeIds = [],
  nonTendikOptions = [],
  loadingNonTendik = false,
  defaultCategory = 'tendik',
  showCategorySelector = true,
}) {
  const [category, setCategory] = useState(defaultCategory)
  const [kasiUnits, setKasiUnits] = useState([])
  const [loadingKasi, setLoadingKasi] = useState(false)
  const [selectedKasiId, setSelectedKasiId] = useState('')
  const [staffList, setStaffList] = useState([])
  const [loadingStaff, setLoadingStaff] = useState(false)
  const [loadError, setLoadError] = useState('')

  const excludedSet = useMemo(() => new Set(excludeIds.map(Number)), [excludeIds])

  useEffect(() => {
    if (category !== 'tendik' || !userId) return
    let active = true
    setLoadingKasi(true)
    setLoadError('')
    fetchKasiUnits(userId)
      .then((rows) => {
        if (active) setKasiUnits(rows)
      })
      .catch((err) => {
        if (active) setLoadError(err.message || 'Gagal memuat daftar Unit / Kasi.')
      })
      .finally(() => {
        if (active) setLoadingKasi(false)
      })
    return () => {
      active = false
    }
  }, [category, userId])

  useEffect(() => {
    if (category !== 'tendik') return
    if (!selectedKasiId) {
      setStaffList([])
      return
    }
    let active = true
    setLoadingStaff(true)
    setLoadError('')
    fetchStaffByKasi(selectedKasiId, userId)
      .then((rows) => {
        if (active) setStaffList(rows)
      })
      .catch((err) => {
        if (active) {
          setStaffList([])
          setLoadError(err.message || 'Gagal memuat daftar staf Tendik.')
        }
      })
      .finally(() => {
        if (active) setLoadingStaff(false)
      })
    return () => {
      active = false
    }
  }, [category, selectedKasiId, userId])

  const availableStaff = useMemo(
    () => staffList.filter((s) => !excludedSet.has(Number(s.id))),
    [staffList, excludedSet]
  )

  const availableNonTendik = useMemo(
    () => nonTendikOptions.filter((c) => !excludedSet.has(Number(c.id))),
    [nonTendikOptions, excludedSet]
  )

  const handleCategoryChange = (nextCategory) => {
    setCategory(nextCategory)
    setSelectedKasiId('')
    setStaffList([])
    onChange?.({ userId: '', user: null, kasiId: null, category: nextCategory })
  }

  const handleKasiChange = (nextKasiId) => {
    setSelectedKasiId(nextKasiId)
    // Aturan Reset: wajib reset pilihan staf menjadi kosong ("") saat Kasi berubah
    onChange?.({ userId: '', user: null, kasiId: nextKasiId || null, category: 'tendik' })
  }

  const handleStaffChange = (nextStaffId) => {
    const found = staffList.find((s) => String(s.id) === String(nextStaffId)) || null
    onChange?.({
      userId: nextStaffId,
      user: found,
      kasiId: selectedKasiId ? Number(selectedKasiId) : null,
      category: 'tendik',
    })
  }

  const handleNonTendikChange = (nextUserId) => {
    const found = nonTendikOptions.find((c) => String(c.id) === String(nextUserId)) || null
    onChange?.({
      userId: nextUserId,
      user: found,
      kasiId: null,
      category: 'non_tendik',
    })
  }

  return (
    <div className="space-y-2">
      {showCategorySelector && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              1. Kategori Pegawai
            </label>
            <select
              value={category}
              onChange={(e) => handleCategoryChange(e.target.value)}
              className={baseSelectClass}
            >
              <option value="tendik">Tendik (Berdasarkan Unit / Kasi)</option>
              <option value="non_tendik">Pimpinan, Kasi &amp; Dosen</option>
            </select>
          </div>

          {category === 'tendik' ? (
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                2. Pilih Unit / Kasi Aktif
              </label>
              <select
                value={selectedKasiId}
                onChange={(e) => handleKasiChange(e.target.value)}
                disabled={loadingKasi}
                className={baseSelectClass}
              >
                <option value="">
                  {loadingKasi ? 'Memuat Unit / Kasi...' : '-- Pilih Unit / Kasi --'}
                </option>
                {kasiUnits.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.jabatan} — {k.nama} ({k.jumlah_staf} Staf)
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                2. Pilih Pegawai
              </label>
              <select
                value={selectedUserId}
                onChange={(e) => handleNonTendikChange(e.target.value)}
                disabled={loadingNonTendik}
                className={baseSelectClass}
              >
                <option value="">
                  {loadingNonTendik ? 'Memuat daftar pegawai...' : '-- Pilih Pimpinan / Kasi / Dosen --'}
                </option>
                {availableNonTendik.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nama} — {c.jabatan}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {category === 'tendik' && (
        <div>
          <label className="block text-[11px] font-bold text-slate-600 mb-1">
            {showCategorySelector ? '3. Pilih Staf Tendik Bawahan Kasi' : 'Pilih Staf Tendik'}
          </label>
          <select
            value={selectedUserId}
            onChange={(e) => handleStaffChange(e.target.value)}
            disabled={!selectedKasiId || loadingStaff || availableStaff.length === 0}
            className={baseSelectClass}
          >
            {!selectedKasiId ? (
              <option value="">Pilih Unit/Kasi terlebih dahulu</option>
            ) : loadingStaff ? (
              <option value="">Memuat daftar staf bawahan...</option>
            ) : availableStaff.length === 0 ? (
              <option value="">Tidak ada staf di bawah Kasi ini</option>
            ) : (
              <>
                <option value="">-- Pilih Staf Tendik --</option>
                {availableStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nama} — {s.jabatan}
                  </option>
                ))}
              </>
            )}
          </select>
        </div>
      )}

      {loadError && (
        <p className="text-[11px] font-medium text-red-600">{loadError}</p>
      )}
    </div>
  )
}

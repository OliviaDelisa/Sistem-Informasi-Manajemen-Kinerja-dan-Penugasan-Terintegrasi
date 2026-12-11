import { API_BASE_URL } from './apiConfig'

function buildHeaders(userId) {
  const headers = {}
  if (userId) headers['x-user-id'] = String(userId)
  return headers
}

async function parseJson(res, fallbackMsg) {
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.message || fallbackMsg)
  return data
}

export async function fetchActiveJabatan(userId) {
  const res = await fetch(`${API_BASE_URL}/jabatan`, { headers: buildHeaders(userId) })
  const data = await parseJson(res, 'Gagal memuat daftar jabatan aktif.')
  return data.data || []
}

export async function fetchKasiUnits(userId) {
  const res = await fetch(`${API_BASE_URL}/users/kasi-units`, { headers: buildHeaders(userId) })
  const data = await parseJson(res, 'Gagal memuat daftar Unit / Kasi aktif.')
  return data.data || []
}

export async function fetchStaffByKasi(kasiId, userId) {
  if (!kasiId) return []
  const res = await fetch(`${API_BASE_URL}/users/kasi/${encodeURIComponent(kasiId)}/staff`, {
    headers: buildHeaders(userId),
  })
  const data = await parseJson(res, 'Gagal memuat daftar staf bawahan Kasi.')
  return data.data || []
}

// FR-03 (Tahap 7D): Unduh PDF Tupoksi resmi berkop FTI Unand via authenticated blob
export async function downloadTupoksiPdf(userId, jabatanId = null, filenameFallback = 'Tupoksi_FTI_Unand.pdf') {
  const qs = jabatanId ? `?jabatan_id=${encodeURIComponent(jabatanId)}` : ''
  const res = await fetch(`${API_BASE_URL}/tupoksi/export-pdf${qs}`, {
    headers: buildHeaders(userId),
  })
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}))
    throw new Error(errData.message || 'Gagal mengunduh dokumen PDF Tupoksi.')
  }
  const blob = await res.blob()
  const disposition = res.headers.get('content-disposition') || ''
  const match = disposition.match(/filename="?([^"]+)"?/i)
  const filename = match?.[1] || filenameFallback
  const blobUrl = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000)
  }
}

// Tahap 7E: Pemeringkatan Tendik Terbaik & Filter Terbanyak-Tersedikit
export async function fetchRankingTendik(userId, params = {}) {
  const qs = new URLSearchParams()
  if (params.sort_by) qs.set('sort_by', params.sort_by)
  if (params.kasi_id) qs.set('kasi_id', String(params.kasi_id))
  if (params.start_date) qs.set('start_date', params.start_date)
  if (params.end_date) qs.set('end_date', params.end_date)
  if (params.search && params.search.trim()) qs.set('search', params.search.trim())
  const queryStr = qs.toString() ? `?${qs.toString()}` : ''
  const res = await fetch(`${API_BASE_URL}/rekap-kinerja/ranking-tendik${queryStr}`, {
    headers: buildHeaders(userId),
  })
  return parseJson(res, 'Gagal memuat pemeringkatan Tendik.')
}

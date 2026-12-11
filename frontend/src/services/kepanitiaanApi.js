import { API_BASE_URL } from './apiConfig'

async function request(path, options) {
  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, options)
  } catch {
    throw new Error('Tidak dapat terhubung ke server backend.')
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.success === false) {
    throw new Error(data.message || 'Permintaan gagal diproses.')
  }
  return data
}

export async function fileToBase64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return window.btoa(binary)
}

export function fetchKepanitiaanList(userId) {
  return request(`/kepanitiaan?userId=${encodeURIComponent(userId)}`)
}

export function fetchKepanitiaanDetail(id, userId) {
  return request(`/kepanitiaan/${encodeURIComponent(id)}?userId=${encodeURIComponent(userId)}`)
}

export function fetchCalonAnggota(userId) {
  return request(`/kepanitiaan/calon-anggota?userId=${encodeURIComponent(userId)}`)
}

export function createKepanitiaan(payload) {
  return request('/kepanitiaan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function tambahAnggotaKepanitiaan(id, payload) {
  return request(`/kepanitiaan/${encodeURIComponent(id)}/anggota`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function fetchBerkasBlob(id, userId) {
  let response
  try {
    response = await fetch(`${API_BASE_URL}/kepanitiaan/${encodeURIComponent(id)}/berkas?userId=${encodeURIComponent(userId)}`)
  } catch {
    throw new Error('Tidak dapat terhubung ke server backend.')
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.message || 'Dokumen tidak dapat dibuka.')
  }
  return response.blob()
}

export function fetchKepanitiaanSaya(userId) {
  return request(`/kepanitiaan/saya?userId=${encodeURIComponent(userId)}`)
}

export function fetchJumlahMenunggu(userId) {
  return request(`/kepanitiaan/saya/jumlah-menunggu?userId=${encodeURIComponent(userId)}`)
}

export function fetchDetailSaya(id, userId) {
  return request(`/kepanitiaan/saya/${encodeURIComponent(id)}?userId=${encodeURIComponent(userId)}`)
}

export function responKepanitiaan(id, { idPengguna, status, alasan }) {
  return request(`/kepanitiaan/saya/${encodeURIComponent(id)}/respons`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idPengguna, status, alasan }),
  })
}

export async function fetchBerkasSayaBlob(id, userId) {
  let response
  try {
    response = await fetch(`${API_BASE_URL}/kepanitiaan/saya/${encodeURIComponent(id)}/berkas?userId=${encodeURIComponent(userId)}`)
  } catch {
    throw new Error('Tidak dapat terhubung ke server backend.')
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.message || 'Dokumen tidak dapat dibuka.')
  }
  return response.blob()
}

export function fetchTugasKepanitiaan(id, userId) {
  return request(`/kepanitiaan/saya/${encodeURIComponent(id)}/tugas?userId=${encodeURIComponent(userId)}`)
}

export function buatTugasKepanitiaan(id, payload) {
  return request(`/kepanitiaan/saya/${encodeURIComponent(id)}/tugas`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function updateProgresTugas(id, idTugas, payload) {
  return request(`/kepanitiaan/saya/${encodeURIComponent(id)}/tugas/${encodeURIComponent(idTugas)}/progres`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function fetchTugasPantau(id, userId) {
  return request(`/kepanitiaan/${encodeURIComponent(id)}/tugas?userId=${encodeURIComponent(userId)}`)
}

export function tutupKepanitiaan(id, idPengguna) {
  return request(`/kepanitiaan/${encodeURIComponent(id)}/selesai`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idPengguna }),
  })
}

// =============================================================================
// TAHAP 6 (#51, #24, #25): Pengajuan SK Dekan -> Superadmin & OCR Gemini API
// =============================================================================

export function submitPengajuanSk(userId, file = null, payloadOrCatatan = '') {
  const formData = new FormData()
  formData.append('idPengguna', String(userId))
  if (typeof payloadOrCatatan === 'string') {
    formData.append('catatanDekan', payloadOrCatatan)
  } else if (payloadOrCatatan && typeof payloadOrCatatan === 'object') {
    const {
      namaKepanitiaan = '',
      jenisDokumen = 'SK',
      konsideran = '',
      tanggalMulai = '',
      tanggalSelesai = '',
      catatanDekan = '',
    } = payloadOrCatatan
    if (namaKepanitiaan) formData.append('namaKepanitiaan', namaKepanitiaan)
    if (jenisDokumen) formData.append('jenisDokumen', jenisDokumen)
    if (konsideran) formData.append('konsideran', konsideran)
    if (tanggalMulai) formData.append('tanggalMulai', tanggalMulai)
    if (tanggalSelesai) formData.append('tanggalSelesai', tanggalSelesai)
    if (catatanDekan) formData.append('catatanDekan', catatanDekan)
  }
  if (file) {
    formData.append('file', file)
  }
  return request('/kepanitiaan/pengajuan-sk', {
    method: 'POST',
    headers: { 'x-user-id': String(userId) },
    body: formData,
  })
}

export function updatePengajuanSk(id, userId, { file = null, catatanDekan = '' } = {}) {
  const formData = new FormData()
  formData.append('idPengguna', String(userId))
  formData.append('catatanDekan', catatanDekan)
  if (file) {
    formData.append('file', file)
  }
  return request(`/kepanitiaan/pengajuan-sk/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'x-user-id': String(userId) },
    body: formData,
  })
}

export function deletePengajuanSk(id, userId) {
  return request(`/kepanitiaan/pengajuan-sk/${encodeURIComponent(id)}?userId=${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: { 'x-user-id': String(userId) },
  })
}

export function fetchPengajuanSkList(userId, status = '') {
  const qs = new URLSearchParams({ userId: String(userId) })
  if (status) qs.set('status', status)
  return request(`/kepanitiaan/pengajuan-sk?${qs.toString()}`, {
    headers: { 'x-user-id': String(userId) },
  })
}

export async function fetchPengajuanSkFileBlob(id, userId) {
  let response
  try {
    response = await fetch(
      `${API_BASE_URL}/kepanitiaan/pengajuan-sk/${encodeURIComponent(id)}/file?userId=${encodeURIComponent(userId)}`,
      { headers: { 'x-user-id': String(userId) } }
    )
  } catch {
    throw new Error('Tidak dapat terhubung ke server backend.')
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.message || 'Dokumen SK tidak dapat dimuat.')
  }
  const contentType = response.headers.get('content-type') || 'application/pdf'
  const rawBlob = await response.blob()
  const blob = new Blob([rawBlob], { type: contentType })
  const blobUrl = URL.createObjectURL(blob)
  return { blob, blobUrl, contentType }
}

export async function runOcrSk(userId, { submissionId = null, file = null } = {}) {
  let response
  try {
    if (file) {
      const formData = new FormData()
      formData.append('idPengguna', String(userId))
      formData.append('file', file)
      response = await fetch(`${API_BASE_URL}/kepanitiaan/ocr-sk`, {
        method: 'POST',
        headers: { 'x-user-id': String(userId) },
        body: formData,
      })
    } else {
      response = await fetch(`${API_BASE_URL}/kepanitiaan/ocr-sk`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': String(userId),
        },
        body: JSON.stringify({ idPengguna: userId, submission_id: submissionId }),
      })
    }
  } catch {
    return {
      success: false,
      fallback: true,
      message: 'Ekstraksi OCR otomatis gagal (tidak dapat terhubung ke server). Silakan isi form secara manual.',
      data: null,
    }
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok && !data.fallback) {
    return {
      success: false,
      fallback: true,
      message: data.message || 'Ekstraksi OCR otomatis gagal, silakan isi form secara manual sambil melihat preview SK.',
      data: null,
    }
  }
  return data
}
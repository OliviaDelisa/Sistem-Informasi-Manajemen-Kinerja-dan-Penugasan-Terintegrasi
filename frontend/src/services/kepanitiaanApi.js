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